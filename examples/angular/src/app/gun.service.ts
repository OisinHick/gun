import { Injectable } from '@angular/core';
import Gun from 'gun';
import { Observable } from 'rxjs';

// The connection to GUN. It goes to /gun on the address of the page, see proxy.conf.json.
@Injectable({ providedIn: 'root' })
export class GunService {
  readonly gun = Gun(location.origin + '/gun');
}

// The fields of a node as an observable, without GUN's own data and deleted fields.
export function on$(node: any): Observable<Record<string, unknown>> {
  return new Observable((subscriber) => {
    let listener: { off(): void } | undefined;
    node.on((data: object, key: string, msg: unknown, event: { off(): void }) => {
      listener = event;
      if (subscriber.closed) {
        return event.off();
      }
      subscriber.next(
        Object.fromEntries(Object.entries(data).filter(([name, value]) => name !== '_' && value !== null)),
      );
    });
    // Stops only this listener. Before the first data there is nothing to stop yet.
    return () => listener?.off();
  });
}
