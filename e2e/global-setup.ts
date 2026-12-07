// reuseExistingServer is on, so make sure the server on PORT is this app and
// not another project's dev server that happens to use the same port.
export default async function globalSetup() {
  const port = Number(process.env.PORT) || 5199
  const html = await (await fetch(`http://localhost:${port}/`)).text()
  if (!html.includes('<title>Workout</title>')) {
    throw new Error(`Port ${port} is serving a different app. Stop it or run with another port, e.g. PORT=5181 npm run e2e`)
  }
}
