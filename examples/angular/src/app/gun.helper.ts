import { Observable } from 'rxjs/Observable';
import { pick } from 'underscore';

// The updates of a node as an observable. `cleanup` leaves out deleted fields and GUN's own data.
export function on$(node, cleanup = true): Observable<any> {
    return Observable.fromEventPattern(
        h => {
            // there is no way to off() an on() until at least one value is triggered
            // so that we can access the event listener to off() it
            const signal = { stop: false };
            node.on((data, key, at, ev) => {
                if (signal.stop) {
                    ev.off();
                } else {
                    // modifying data directly does not seem to work...
                    h(cleanup ? pick(data, (v, k) => v !== null && k !== '_') : data);
                }
            });
            return signal;
        },
        (h, signal) => { signal.stop = true; }
    );
}

// The value of a node, once.
export function val$(node): Observable<any> {
    return new Observable(o => node.once(v => {
        o.next(v);
        o.complete();
    }));
}
