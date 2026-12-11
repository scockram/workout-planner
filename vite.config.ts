import { defineConfig } from 'vite'

export default defineConfig({
  // Relative asset paths, so the build works wherever it is served from (e.g. GitHub Pages under /workout-planner/).
  base: './',
  build: {
    // Browsers with light-dark(). For older targets the build rewrites light-dark() into a prefers-color-scheme
    // media query, which ignores the color-scheme the Dark mode switch sets, so the switch stops working.
    cssTarget: ['chrome123', 'edge123', 'firefox120', 'safari17.5'],
  },
})
