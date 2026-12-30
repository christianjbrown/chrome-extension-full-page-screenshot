// Vite hands a file's text to a test that imports it with ?raw.
declare module "*?raw" {
  const text: string;
  export default text;
}

// Vite's way of reading every file that matches a pattern.
interface ImportMeta {
  glob(
    pattern: string,
    options: { query: "?raw"; import: "default"; eager: true },
  ): Record<string, string>;
}
