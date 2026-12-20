/**
 * A pretend Supabase for tests: tables in memory, behind the same calls the app makes, with every
 * query written down. Tests can then say "45 people, 3 queries" and catch a query inside a loop.
 */

type Row = Record<string, unknown>;

export interface Query {
  table: string;
  action: "select" | "insert" | "update" | "upsert" | "delete" | "users" | "user";
  columns?: string;
  rows?: number;
}

export interface FakeUser {
  id: string;
  email?: string;
}

/** "company_name:company_intelligence->>name" reads a field inside a JSON column */
function pick(row: Row, columns: string): Row {
  if (columns === "*") return structuredClone(row);
  return Object.fromEntries(
    columns.split(",").map((part) => {
      const [name, path = name] = part.trim().split(":");
      const [column, field] = path.split("->>");
      const value = field ? (row[column] as Row | null)?.[field] : row[column];
      return [name, structuredClone(value ?? null)];
    })
  );
}

class FakeQuery implements PromiseLike<{ data: unknown; error: { message: string } | null }> {
  private action: Query["action"] = "select";
  private columns = "*";
  private wantsRows = false;
  private body: Row[] = [];
  private filters: ((row: Row) => boolean)[] = [];
  private sort: { column: string; ascending: boolean } | null = null;
  private max = Infinity;
  private one: "single" | "maybe" | null = null;

  constructor(
    private readonly db: FakeSupabase,
    private readonly table: string
  ) {}

  private act(action: Query["action"], body: Row | Row[] = []) {
    this.action = action;
    // What's sent is what it was when it was sent
    this.body = structuredClone(Array.isArray(body) ? body : [body]);
    return this;
  }
  private where(test: (row: Row) => boolean) {
    this.filters.push(test);
    return this;
  }

  select(columns = "*") {
    this.columns = columns;
    this.wantsRows = true;
    return this;
  }
  insert = (rows: Row | Row[]) => this.act("insert", rows);
  update = (row: Row) => this.act("update", row);
  upsert = (rows: Row | Row[]) => this.act("upsert", rows);
  delete = () => this.act("delete");
  eq = (c: string, v: unknown) => this.where((r) => r[c] === v);
  in = (c: string, v: unknown[]) => this.where((r) => v.includes(r[c]));
  is = (c: string, v: unknown) => this.where((r) => (r[c] ?? null) === v);
  gt = (c: string, v: string) => this.where((r) => String(r[c]) > v);
  /** Only the one the daily sends use: "last_sent_on.is.null,last_sent_on.neq.2026-12-20" */
  or = (test: string) => {
    const [, column, date] = /^(\w+)\.is\.null,\1\.neq\.(.+)$/.exec(test)!;
    return this.where((r) => r[column] !== date);
  };
  order = (column: string, { ascending = true } = {}) => {
    this.sort = { column, ascending };
    return this;
  };
  limit = (n: number) => {
    this.max = n;
    return this;
  };
  single = () => {
    this.one = "single";
    return this;
  };
  maybeSingle = () => {
    this.one = "maybe";
    return this;
  };

  then<A, B>(ok?: ((v: { data: unknown; error: { message: string } | null }) => A | PromiseLike<A>) | null, no?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return this.run().then(ok, no);
  }

  private async run() {
    const { db, table, action } = this;
    const asked: Query = { table, action, ...(action === "select" ? { columns: this.columns } : {}), ...(this.body.length ? { rows: this.body.length } : {}) };
    db.queries.push(asked);
    await new Promise((r) => setTimeout(r, db.delayMs));
    const failure = db.fail?.(asked);
    if (failure) return { data: null, error: { message: failure } };

    const rows = (db.tables[table] ??= []);
    const matching = () => rows.filter((row) => this.filters.every((test) => test(row)));
    let result: Row[];
    if (action === "insert" || action === "upsert") {
      const key = table === "research_cache" ? "key" : "id";
      result = this.body.map((row) => {
        const there = action === "upsert" ? rows.find((r) => r[key] === row[key]) : undefined;
        if (there) return Object.assign(there, row);
        rows.push(row);
        return row;
      });
    } else if (action === "update") {
      result = matching();
      // Like the trigger on sessions: every change moves updated_at
      result.forEach((row) => Object.assign(row, this.body[0], table === "sessions" ? { updated_at: `v${++db.version}` } : {}));
    } else if (action === "delete") {
      result = matching();
      db.tables[table] = rows.filter((row) => !result.includes(row));
    } else {
      result = matching();
      if (this.sort) {
        const { column, ascending } = this.sort;
        result.sort((a, b) => String(a[column]).localeCompare(String(b[column]), "en", { numeric: true }) * (ascending ? 1 : -1));
      }
    }
    const data = this.wantsRows ? result.slice(0, this.max).map((row) => pick(row, this.columns)) : null;
    if (!this.one) return { data, error: null };
    if (data?.length) return { data: data[0], error: null };
    return { data: null, error: this.one === "single" ? { message: "No rows" } : null };
  }
}

export class FakeSupabase {
  queries: Query[] = [];
  version = 100;
  delayMs = 1;
  /** Return a message to make that query fail */
  fail: ((query: Query) => string | undefined) | null = null;

  constructor(
    public tables: Record<string, Row[]> = {},
    private readonly users: FakeUser[] = []
  ) {}

  from = (table: string) => new FakeQuery(this, table);
  auth = {
    admin: {
      listUsers: async ({ page, perPage }: { page: number; perPage: number }) => {
        this.queries.push({ table: "auth.users", action: "users" });
        return { data: { users: this.users.slice((page - 1) * perPage, page * perPage) }, error: null };
      },
      getUserById: async (id: string) => {
        this.queries.push({ table: "auth.users", action: "user" });
        return { data: { user: this.users.find((u) => u.id === id) ?? null }, error: null };
      },
    },
  };

  /** Queries on one table since the last look */
  take(table?: string): Query[] {
    const taken = this.queries.filter((q) => !table || q.table === table);
    this.queries = this.queries.filter((q) => table && q.table !== table);
    return taken;
  }

  /** The app's getSupabase() gives this one from now on, with nothing remembered from before. */
  install(): this {
    process.env.SUPABASE_URL = "https://fake.invalid";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "fake";
    const app = globalThis as unknown as Record<string, unknown> & { __sharedCaches?: Map<string, Map<string, unknown>>; __intelligenceStore?: Map<string, unknown>; __questionCounts?: Map<string, unknown> };
    app.__supabaseClient = this;
    app.__sharedCaches?.forEach((cache) => cache.clear());
    app.__intelligenceStore?.clear();
    app.__questionCounts?.clear();
    return this;
  }
}
