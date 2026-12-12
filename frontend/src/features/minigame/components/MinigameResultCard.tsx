import { useChallenge } from '../hooks/useMinigame';
import { resultFor, ROUND_SIZE } from '../model/minigame';
import { MinigameChallengeCard } from './MinigameChallengeCard';

interface Props {
  challengeId: string;
  /** The other participant of the conversation, who is the other player. */
  otherUserId: string;
  name: string;
  onOpen: () => void;
}

/**
 * The result message of a challenge in the direct chat, with who won and the scores read from
 * the challenge (TG-97, criterion 3). While they load, or if they cannot be read, the card
 * still offers the result.
 */
export function MinigameResultCard({ challengeId, otherUserId, name, onOpen }: Props) {
  const challenge = useChallenge(challengeId).data;
  const result =
    challenge && challenge.result
      ? resultFor(
          challenge,
          challenge.result,
          challenge.challenger_id === otherUserId ? challenge.opponent_id : challenge.challenger_id,
        )
      : undefined;
  return (
    <MinigameChallengeCard
      kind="result"
      mine={false}
      name={name}
      onOpen={onOpen}
      {...(result ? { result, total: ROUND_SIZE } : {})}
    />
  );
}
