import { useState } from 'react';
import gun from './gun';
import useNode from './useNode';

const node = gun.get('react/todos');

// Todo list: each todo is one field of a node. Click a todo to delete it.
export default function Todos() {
  const todos = useNode(node);
  const [text, setText] = useState('');

  const add = (event) => {
    event.preventDefault();
    if (text) {
      node.get(crypto.randomUUID()).put(text);
      setText('');
    }
  };

  // Anyone can write here: show only text, React cannot render an object.
  const shown = Object.entries(todos).filter(([, todo]) => todo && typeof todo === 'string');
  return (
    <>
      <form onSubmit={add}>
        <input value={text} onChange={(event) => setText(event.target.value)} placeholder="new todo" />
        <button>Add</button>
      </form>
      <ul>
        {shown.map(([key, todo]) => (
          <li key={key} onClick={() => node.get(key).put(null)}>
            {todo}
          </li>
        ))}
      </ul>
    </>
  );
}
