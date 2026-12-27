import { useEffect, useState } from 'react';

// The fields of a GUN node as React state: {key: value}, without GUN's own data and deleted fields.
// `node` must be the same chain in every render, so make it outside of the component.
export default function useNode(node) {
  const [fields, setFields] = useState({});

  useEffect(() => {
    let listener;
    let stopped = false;
    node.on((data, key, msg, event) => {
      listener = event;
      if (stopped) {
        return event.off();
      }
      setFields(
        Object.fromEntries(Object.entries(data).filter(([name, value]) => name !== '_' && value !== null))
      );
    });
    // Stops only this listener. Before the first data there is nothing to stop yet.
    return () => {
      stopped = true;
      if (listener) {
        listener.off();
      }
    };
  }, [node]);

  return fields;
}
