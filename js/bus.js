/* bus.js — micro pub/sub, uniquement pour éviter un cycle d'import entre la
   carte et le panneau (chacun réagit aux mêmes événements sans se connaître). */
'use strict';
const subs = new Map();
export const bus = {
  on(evt, fn) {
    if (!subs.has(evt)) subs.set(evt, []);
    subs.get(evt).push(fn);
  },
  emit(evt, arg) {
    for (const fn of subs.get(evt) || []) fn(arg);
  },
};
