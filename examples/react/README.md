# GUN with React

`todo.html` is a very small todo app that needs no build step. Use it as a template to get started: run `npm start` in the root folder of GUN and open <http://localhost:8765/react/todo.html>.

The other files are an app made with [Vite](https://vite.dev) and React 19, with a todo list, a chat and a JSON editor. To run it:

1. Start a relay: `npm start` in the root folder of GUN. It uses port 80 or 8765; set `PORT=8765` to be sure.
2. In a copy of this folder: `npm install`, then `npm run dev`.

The app connects to `/gun` on its own address, and `vite.config.js` passes that on to the relay on port 8765.

`src/useNode.js` is the part to reuse: a hook that turns a GUN node into React state.
