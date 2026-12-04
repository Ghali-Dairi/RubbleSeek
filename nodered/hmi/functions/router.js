// Operator clicks from every widget: {topic: 'ui', payload: {to, do, ...}} -> the function that owns that state.
// to = 'exam' (exam controller), 'alarm' (hub: ack / resolve), 'tour' (demo tours and scenarios), else the rescue core.
const p = msg.payload || {};
const to = {exam: 1, alarm: 2, tour: 3}[p.to] || 0;
const out = [null, null, null, null];
out[to] = {topic: 'ui', payload: p};
return out;
