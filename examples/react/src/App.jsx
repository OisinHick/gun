import Todos from './Todos';
import Chat from './Chat';
import Json from './Json';

// Shows the three examples.
export default function App() {
  return (
    <>
      <h1>React examples</h1>
      <h2>Todo</h2>
      <Todos />
      <hr />
      <h2>Chat</h2>
      <Chat />
      <hr />
      <h2>JSON</h2>
      <Json />
    </>
  );
}
