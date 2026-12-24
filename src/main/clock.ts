/** Seconds by the computer's clock, which is the same for every process and never jumps. */
export const now = () => Number(process.hrtime.bigint()) / 1e9
