`todo.html` is a very small todo app that needs no build step. Use it as a template to get started with React + GUN: run `npm start` in the root folder of GUN and open <http://localhost:8765/react/todo.html>.

There are three other simple examples (todo list, chat and JSON editor) in the `src` folder, made for [Create React App](https://create-react-app.dev) and React 16 or 17. There is no `package.json` here. To run them:

1. Make a new app, and install React 17 and GUN in it: `npm install react@17 react-dom@17 gun`.
2. Replace its `src` and `public` folders with those of this example.
3. Run `npm start`. The app connects to `/gun` on its own address, so pass that path on to a GUN relay, for example with `"proxy": "http://localhost:8765"` in `package.json`.

If you want to see more advanced examples, check out any of [Nick's React apps](https://github.com/nmaro?tab=repositories&q=gun).
