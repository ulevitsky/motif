import assert from 'node:assert/strict';
import test from 'node:test';
import { toast } from 'sonner';
import { activity, trackRequest } from '../src/lib/activity.ts';

test('concurrent requests keep the activity indicator active until every request finishes', () => {
  const snapshots = [];
  const unsubscribe = activity.subscribe(() => snapshots.push(activity.getSnapshot()));
  const first = trackRequest('/models', 'GET');
  const second = trackRequest('/pairs', 'GET');
  first();
  assert.equal(activity.getSnapshot(), 1);
  first(); // Repeated completion cannot underflow the request count.
  second();
  unsubscribe();
  assert.deepEqual(snapshots, [1, 2, 1, 0]);
});

test('connection failures returned with HTTP success remain error notifications', () => {
  const finish = trackRequest('/settings/test-comfyui', 'POST');
  finish(undefined, { ok: false, detail: 'Connection refused' });
  const notification = toast.getHistory().at(-1);
  assert.equal(notification.type, 'error');
  assert.equal(notification.title, 'Connection refused');
  assert.equal(activity.getSnapshot(), 0);
});

test('mutations replace their loading notification with a success or failure', () => {
  const success = trackRequest('/uploads', 'POST');
  const loading = toast.getHistory().at(-1);
  assert.equal(loading.type, 'loading');
  success();
  const saved = toast.getHistory().find(item => item.id === loading.id);
  assert.equal(saved.type, 'success');
  assert.equal(saved.title, 'Image uploaded');
  const failure = trackRequest('/models', 'POST');
  failure('Server unavailable');
  assert.equal(toast.getHistory().at(-1).type, 'error');
  assert.equal(activity.getSnapshot(), 0);
});

test('background generation polling does not flash the global loading indicator', () => {
  const finish = trackRequest('/generations/123', 'GET');
  assert.equal(activity.getSnapshot(), 0);
  finish();
  assert.equal(activity.getSnapshot(), 0);
});
