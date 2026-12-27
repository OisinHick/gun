import { useEffect, useState } from 'react';
import gun from './gun';

const node = gun.get('react/chat');

// Chat: each message is a node of its own in a set.
export default function Chat() {
  const [messages, setMessages] = useState({});
  const [who, setWho] = useState(() => localStorage.getItem('react-chat-name') || '');
  const [what, setWhat] = useState('');

  useEffect(() => {
    const all = node.map();
    all.on((message, key) => setMessages((known) => ({ ...known, [key]: { ...message } })));
    return () => all.off();
  }, []);

  const send = (event) => {
    event.preventDefault();
    if (what) {
      localStorage.setItem('react-chat-name', who);
      node.set({ who: who || 'anonymous', what, when: Date.now() });
      setWhat('');
    }
  };

  // Anyone can write here: String() because React cannot render an object.
  const sorted = Object.entries(messages)
    .filter(([, message]) => message.what && message.when)
    .sort(([, a], [, b]) => a.when - b.when);
  return (
    <>
      <ul>
        {sorted.map(([key, message]) => (
          <li key={key}>
            <b>{String(message.who)}:</b> {String(message.what)}
            <span className="when">{new Date(message.when).toLocaleString()}</span>
          </li>
        ))}
      </ul>
      <form onSubmit={send}>
        <input value={who} className="who" onChange={(event) => setWho(event.target.value)} placeholder="name" />
        <input value={what} className="what" onChange={(event) => setWhat(event.target.value)} placeholder="message" />
        <button>Send</button>
      </form>
    </>
  );
}
