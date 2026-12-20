/** App form styles: 40px fields with labels above, one white primary, a dark secondary, an outlined danger. */

/**
 * Add the right padding per field: pr-3.5, or pr-10 when a button sits inside it.
 * The text is 16px on touch screens: iOS zooms the whole page when a focused field is any smaller.
 */
export const FIELD =
  "w-full h-10 rounded-[10px] bg-field border border-line-strong hover:border-line-hover focus:border-violet focus:shadow-[0_0_0_4px_rgba(139,92,246,0.16)] pl-3.5 text-[15px] pointer-coarse:text-[16px] text-ink placeholder:text-muted outline-none transition-[border-color,box-shadow] duration-200 disabled:opacity-60";

export const LABEL = "block text-[14px] font-medium text-body mb-2";

const PRESS = "active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed disabled:active:scale-100 transition cursor-pointer";

const PRIMARY_LOOK = `h-10 rounded-full bg-ink text-page text-[14px] font-semibold hover:bg-strong ${PRESS}`;
const SECONDARY_LOOK = `h-10 rounded-full bg-field border border-line-strong hover:border-line-hover hover:bg-hover text-[14px] font-medium text-ink ${PRESS}`;

/** Full-width, for narrow forms such as login */
export const PRIMARY = `w-full ${PRIMARY_LOOK}`;
export const SECONDARY = `w-full inline-flex items-center justify-center gap-2.5 ${SECONDARY_LOOK}`;

/** Sized to their label, for settings rows and dialogs */
export const PRIMARY_INLINE = `inline-flex items-center justify-center gap-2 px-5 ${PRIMARY_LOOK}`;
export const SECONDARY_INLINE = `inline-flex items-center justify-center gap-2 px-4 ${SECONDARY_LOOK}`;
export const DANGER_INLINE = `inline-flex items-center justify-center gap-2 h-10 px-5 rounded-full border border-danger-line text-[14px] font-medium text-danger hover:bg-danger-line/25 ${PRESS}`;

export const TEXT_LINK = "text-[13px] text-soft hover:text-strong transition-colors cursor-pointer disabled:opacity-60";
