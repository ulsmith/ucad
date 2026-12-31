# uCad

![uCad with the ROMA Assembly open](image.png)

uCad (Ulsmith CAD) is an open-source CAD app that runs in the browser. Sketch, build solids, and look at them in the 3D view. It is an alpha (`0.2.3`), running at [https://ucad.ulsmith.net](https://ucad.ulsmith.net).

Parts are files on this computer. Open and save them from a local folder.

## Modelling

- **Sketch.** Line, curve, arc, circle, rectangle, polygon, text, trim, offset, mirror, and constraints.
- **Solids.** Cube, cylinder, tube, cone, sphere, torus, polygon prism, pyramid, and thread.
- **From a sketch.** Extrude, cut, revolve, sweep, loft, and sheet metal (bend and flat pattern).
- **Change a solid.** Round, chamfer, shell, slice, pattern, circular pattern, and mirror.
- **Combine.** Merge, diff, and intersect.
- **Assemblies.** Place parts together.
- **Tools.** Measure, and a third-angle drawing.
- **Export.** STL (mesh) and STEP (solid).
- **Look.** Light or dark, perspective or parallel. The Help panel walks through each command.

## How it is built

The page is TypeScript and web components, bundled with Vite. The model view is Three.js. Solids are built with [replicad](https://github.com/sgenoud/replicad) and Open CASCADE, in a web worker.

## Run it

You need Node.js 20 or newer.

```
npm install
npm run dev
```

Open [http://localhost:5191](http://localhost:5191). The port is `VITE_PORT` in `.env`. Copy `.env` to `.env.local` to override a value. Vite loads `.env` first, then `.env.local`.

Saving and opening a folder on this computer uses the browser’s folder picker, which Chromium provides.

```
npm test             # unit tests (Jest)
npm run test:coverage # the same tests, with a coverage report
npm run build     # production build into dist/
npm run preview   # serve that build
```

## Google Drive

uCad can save and open parts on Google Drive. To do this, you need to create a Google Cloud project and enable the Drive API. You also need to create a OAuth client ID and secret.

1. Go to the [Google Cloud Console](https://console.cloud.google.com/) and create a new project.
2. Enable the Drive API for your project.
3. Create a OAuth client ID and secret.
4. Copy the client ID and secret to the `.env` file.
5. Run the app.
