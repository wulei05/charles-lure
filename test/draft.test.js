const { partitionDrafts } = require('../miniprogram/utils/draft');
const drafts = [{ draftId: 'draft_1', collection: 'catches', data: {} }];

test('online -> all to sync', () => {
  expect(partitionDrafts(drafts, true)).toEqual({ toSync: drafts, toKeep: [] });
});
test('offline -> all kept', () => {
  expect(partitionDrafts(drafts, false)).toEqual({ toSync: [], toKeep: drafts });
});
test('empty safe', () => {
  expect(partitionDrafts([], true)).toEqual({ toSync: [], toKeep: [] });
});
