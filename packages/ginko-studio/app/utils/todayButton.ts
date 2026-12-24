// A Today button grows with its label: a label of two or three lines (a narrow column, a long word, a touch screen's
// larger text, a long task name a site defines) wraps inside it, never out of it (round Q-20, slice 5 F2). The button's
// own height becomes its least height. Cards and the rows of "Wartet auf dich" use the same classes.
const GROW = 'h-auto pointer-coarse:h-auto whitespace-normal py-1.5 leading-[18px] max-w-full'
export const GROW_DEFAULT = `${GROW} min-h-9 pointer-coarse:min-h-11`
export const GROW_SM = `${GROW} min-h-8 pointer-coarse:min-h-11`
