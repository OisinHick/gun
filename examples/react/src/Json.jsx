import { useState } from 'react';
import gun from './gun';
import useNode from './useNode';

const node = gun.get('react/json');

// JSON editor: shows the fields of one node, to edit and to add.
export default function Json() {
  const fields = useNode(node);
  const [newField, setNewField] = useState('');

  const add = (event) => {
    event.preventDefault();
    if (newField) {
      node.get(newField).put('value');
      setNewField('');
    }
  };

  return (
    <>
      <ul>
        {Object.entries(fields).map(([key, value]) => (
          <li key={key}>
            <b>{key}:</b>{' '}
            <input value={String(value)} onChange={(event) => node.get(key).put(event.target.value)} />
          </li>
        ))}
      </ul>
      <form onSubmit={add}>
        <input value={newField} onChange={(event) => setNewField(event.target.value)} placeholder="new field" />
        <button>Add field</button>
      </form>
    </>
  );
}
