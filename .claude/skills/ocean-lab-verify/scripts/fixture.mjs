// Same development entry as openLab in frontend/e2e/support/lab.ts. Intercept only this
// browser's entry request, including Vite's ?t= suffix. The server still serves the game.
export function useLaboratory(target) {
  return target.route(
    (url) => url.pathname === '/src/main.ts',
    (route) => route.fulfill({ contentType: 'text/javascript', body: "import '/src/laboratory.ts'" }),
  );
}
