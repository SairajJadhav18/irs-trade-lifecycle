/// <reference types="vite/client" />
declare module '*.sql?raw' { const s: string; export default s; }
declare module '*.md?raw' { const s: string; export default s; }
