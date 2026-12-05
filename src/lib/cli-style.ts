const ansi = (code: string) => (s: string) => `\x1b[${code}m${s}\x1b[0m`;

export const bold = ansi("1");
export const green = ansi("32");
export const yellow = ansi("33");
export const cyan = ansi("36");
export const dim = ansi("2");

export const ok = (s: string) => console.log(`  ${green("✓")}  ${s}`);
export const warn = (s: string) => console.log(`  ${yellow("⚠")}  ${s}`);
export const info = (s: string) => console.log(`  ${cyan("→")}  ${s}`);
export const dryRunLine = (s: string) => console.log(`  ${dim("[dry-run]")}  ${s}`);