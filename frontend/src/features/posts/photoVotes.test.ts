import { makePost } from '../../../__mocks__/posts';
import { withVote } from './photoVotes';

const a = makePost(1, { votes_count: 2, voted_by_me: true });
const b = makePost(2, { votes_count: 0 });

describe('withVote (TG-67)', () => {
  it('moves my vote to the new photo: one vote per event', () => {
    const [first, second] = withVote([a, b], b.id);

    expect([first.votes_count, first.voted_by_me]).toEqual([1, false]);
    expect([second.votes_count, second.voted_by_me]).toEqual([1, true]);
  });

  it('withdraws my vote with null', () => {
    const [first, second] = withVote([a, b], null);

    expect([first.votes_count, first.voted_by_me]).toEqual([1, false]);
    expect(second).toBe(b);
  });

  it('leaves the photo I had already voted as it was', () => {
    expect(withVote([a, b], a.id)).toEqual([a, b]);
  });

  it('never counts below zero', () => {
    const [only] = withVote([makePost(3, { votes_count: 0, voted_by_me: true })], null);

    expect(only.votes_count).toBe(0);
  });
});
