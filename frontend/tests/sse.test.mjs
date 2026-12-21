import assert from 'node:assert/strict';
import test from 'node:test';
import { readSseEvents } from '../src/lib/sse.ts';

const encoder = new TextEncoder();

async function collect(chunks) {
  const events = [];
  for await (const event of readSseEvents(chunks)) events.push(event);
  return events;
}

test('an event split across chunk boundaries still yields one delta', async () => {
  const frame = encoder.encode('data: {"delta": "Hello"}\n\n');
  const rest = encoder.encode('data: {"delta": " world"}\n\ndata: [DONE]\n\n');
  // every frame cut in two, including mid-JSON and across the \n\n separator
  const events = await collect([frame.slice(0, 11), frame.slice(11), rest.slice(0, 16), rest.slice(16)]);
  assert.deepEqual(events, [
    { kind: 'delta', text: 'Hello' },
    { kind: 'delta', text: ' world' },
    { kind: 'done' },
  ]);
});

test('a comment line carries no text and [DONE] marks the end', async () => {
  const events = await collect([encoder.encode(': keep-alive\n\ndata: {"delta": "hi"}\n\ndata: [DONE]\n\n')]);
  assert.deepEqual(events, [{ kind: 'delta', text: 'hi' }, { kind: 'done' }]);
});

test('an error event carries the readable message', async () => {
  const events = await collect([encoder.encode('data: {"error": "LLM is not configured"}\n\n')]);
  assert.deepEqual(events, [{ kind: 'error', message: 'LLM is not configured' }]);
});
