# GUN with Angular

A todo list with GUN and Angular 22. The part to reuse is `src/app/gun.service.ts`: the connection, and a function that turns a GUN node into an RxJS observable.

To run it:

1. Start a relay: `npm start` in the root folder of GUN. It uses port 80 or 8765; set `PORT=8765` to be sure.
2. In a copy of this folder: `npm install`, then `npm start`, and open <http://localhost:4200>.

The app connects to `/gun` on its own address, and `proxy.conf.json` passes that on to the relay on port 8765.
