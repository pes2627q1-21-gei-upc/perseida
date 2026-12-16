import { LinearGradient } from 'expo-linear-gradient';
import { Warning, WarningCircle } from 'phosphor-react-native';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  type AccessibilityActionEvent,
  AccessibilityInfo,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { errorMessage } from '../../../shared/errors';
import { type Theme, useTheme } from '../../../shared/theme';
import { QuietButton, useCalmMotion, useReduceTransparency } from '../../../shared/ui';
import { type BubbleSurface, bubbleSurface } from '../bubbleSurface';
import type { MessageItem, PendingItem } from '../chatItems';
import { dateTimeFormat } from '../dateFormat';
import { rowSurface } from '../rowSurface';
import { loadedRatio, PHOTO_MAX_HEIGHT, PHOTO_RATIO } from '../../posts/photoRatio';
import { mediaUrl } from '../../posts/postImage';
import { useAnnounceOnIos } from '../../../shared/a11y/useAnnounceOnIos';
import { UserName } from '../../profile/components/UserName';
import type { ReportedContentType } from '../../reports/api/reports';
import { ContentMenu } from '../../reports/components/ContentMenu';
import { ActionSurface } from './ActionSurface';
import { ModerationNote, moderationNoteLabel } from '../../../shared/moderation/ModerationNote';

interface Props {
  item: MessageItem | PendingItem;
  /** Sends a failed message again, with the same `clientMessageId`. */
  onRetry?: (clientMessageId: string) => void;
  /** Drops a refused message from the room. */
  onDiscard?: (clientMessageId: string) => void;
  /** It arrived while the room is open: it floats in, unless the person asked for reduced motion. */
  entering?: boolean;
  /** What the message is when someone reports it: a message of a public room unless told otherwise. */
  reportType?: Extract<ReportedContentType, 'chat_message' | 'direct_message'>;
}

type Styles = ReturnType<typeof createStyles>;

/**
 * Moves the screen reader focus to an element. react-native-web has no `sendAccessibilityEvent`
 * (calling it throws), so there the element takes the focus itself. It never throws.
 */
function moveFocusTo(element: ComponentRef<typeof View>) {
  if (typeof AccessibilityInfo.sendAccessibilityEvent === 'function')
    AccessibilityInfo.sendAccessibilityEvent(element, 'focus');
  else element.focus?.();
}

/** Soft pulse of a message on its way; still with reduced motion. */
function SendingDot({ styles }: { styles: Styles }) {
  const { duration } = useTheme();
  const reduceMotion = useCalmMotion();
  const opacity = useSharedValue(1);
  useEffect(() => {
    if (reduceMotion) {
      // A screen reader switched on after the first render: the pulse already started (WCAG 2.2.2).
      cancelAnimation(opacity);
      opacity.value = 1;
      return undefined;
    }
    opacity.value = withRepeat(
      // Stryker disable next-line ObjectLiteral,ArithmeticOperator: pace of the pulse, visual only.
      withTiming(PULSE_LOW, { duration: duration.slow * 2, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
    return () => cancelAnimation(opacity);
  }, [reduceMotion, opacity, duration.slow]);
  // Stryker disable next-line ArrowFunction,ObjectLiteral: opacity of the pulse, visual only.
  const pulse = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <Animated.View
      testID="chat-sending-dot"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      // Stryker disable next-line ArrayDeclaration: look of the dot, visual only.
      style={[styles.dot, pulse]}
    />
  );
}

/**
 * The material under the text: the 1 px highlight of the glass and, on mine, the veil of the
 * accent (a message on its way has no veil yet: it is plain glass, not yet set).
 */
function BubbleSkin({
  surface,
  sending,
  styles,
}: {
  surface: BubbleSurface;
  sending: boolean;
  styles: Styles;
}) {
  const { colors } = useTheme();
  return (
    <>
      {surface.tint !== undefined && !sending && (
        <View testID="chat-bubble-veil" pointerEvents="none" style={styles.veil} />
      )}
      <LinearGradient
        colors={colors.gel.highlight}
        // Stryker disable next-line ObjectLiteral: direction of the highlight, visual only.
        start={{ x: 0, y: 0 }}
        // Stryker disable next-line ObjectLiteral: direction of the highlight, visual only.
        end={{ x: 1, y: 0 }}
        pointerEvents="none"
        style={styles.line}
      />
    </>
  );
}

/**
 * Why a message did not go, on a glass note next to the bubble: an icon and the text in the
 * danger colour, measured legible on that glass over the whole scene (never on the bare sky).
 */
function ProblemNote({ failed, text, styles }: { failed: boolean; text: string; styles: Styles }) {
  const { colors, iconSizes } = useTheme();
  const Icon = failed ? WarningCircle : Warning;
  return (
    <View style={styles.note}>
      <View
        testID="chat-message-problem-icon"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {/* Stryker disable next-line StringLiteral: icon weight, visual only. */}
        <Icon size={iconSizes.sm} color={colors.state.danger} weight="fill" />
      </View>
      <Text accessibilityLiveRegion="polite" style={styles.noteText}>
        {text}
      </Text>
    </View>
  );
}

/** Float-up of a message that has just arrived; at once with reduced motion or for the history. */
function useFloatIn(entering: boolean) {
  const { duration } = useTheme();
  const reduceMotion = useReducedMotion();
  const shown = useSharedValue(entering && !reduceMotion ? 0 : 1);
  useEffect(() => {
    if (shown.value === 1) return;
    // Stryker disable next-line ObjectLiteral: curve of the entrance, visual only.
    shown.value = withTiming(1, { duration: duration.fast, easing: Easing.out(Easing.cubic) });
  }, [shown, duration.fast]);
  return useAnimatedStyle(() => ({
    opacity: shown.value,
    // Stryker disable next-line ArithmeticOperator: distance of the float, visual only.
    transform: [{ translateY: (1 - shown.value) * ENTER_OFFSET }],
  }));
}

/**
 * One message of the room (TG-469), read as a single element: «author, time: text». Mine is
 * glass tinted with the accent and the others' plain glass; a message on its way is busy and pulses, and one that did not go
 * says so in text, with an icon (never only colour), and offers to retry it next to the bubble.
 */
export function MessageBubble({
  item,
  onRetry,
  onDiscard,
  entering = false,
  reportType = 'chat_message',
}: Props) {
  const { t, i18n } = useTranslation();
  const theme = useTheme();
  const reduceTransparency = useReduceTransparency();
  const enter = useFloatIn(entering);
  const bubble = useRef<ComponentRef<typeof View>>(null);
  // A <div> only takes the focus from code with a tab index; -1 keeps it out of the tab order.
  const webFocusable = Platform.OS === 'web' ? ({ tabIndex: -1 } as const) : {};

  const [reportRequest, setReportRequest] = useState(0);

  const mine = item.kind === 'pending' || item.mine;
  const hidden = item.kind === 'message' && item.message.hidden;
  // Only the author sees that her message is still being moderated (TG-81).
  const moderation =
    item.kind === 'message' && item.mine ? item.message.moderation_status : 'approved';
  // Only a message of someone else that the server already has can be reported: it has an id.
  // A message hidden by moderation was already reported and reviewed (TG-740).
  const reportableId =
    item.kind === 'message' && !item.mine && !hidden ? item.message.id : undefined;
  // Only a reportable message is pressable: a long press or a custom action of a screen reader
  // reach the same dialog as the button. The others are plain views.
  const Bubble = reportableId ? Pressable : View;
  const reportProps = reportableId
    ? {
        onLongPress: () => setReportRequest((count) => count + 1),
        accessibilityActions: [{ name: 'report', label: t('reports.menu.report') }],
        onAccessibilityAction: (event: AccessibilityActionEvent) => {
          if (event.nativeEvent.actionName === 'report') setReportRequest((count) => count + 1);
        },
      }
    : {};
  const surface = bubbleSurface(theme.colors, mine, reduceTransparency);
  const styles = createStyles(theme, surface, reduceTransparency);
  const you = t('chat.you');
  const sending = item.kind === 'pending' && item.status === 'sending';
  const failure = item.kind === 'pending' ? item.error : undefined;
  const failed = item.kind === 'pending' && item.status === 'failed';
  let problem = '';
  if (failed && failure) problem = errorMessage(t, failure.code, failure.retryable);
  else if (item.kind === 'pending' && !sending) problem = t(`chat.message.${item.status}`);
  // A refusal without its reason is taken as one that may go through later.
  const canRetry = !failed || (failure?.retryable ?? true);
  useAnnounceOnIos(problem || undefined);

  // The photo of the message (TG-949): the address of the API for a sent one, the local one while
  // it is on its way. A hidden message shows none.
  const photoUri = hidden
    ? undefined
    : item.kind === 'message'
      ? mediaUrl(item.message.image_url ?? null)
      : item.image;
  const [photoRatio, setPhotoRatio] = useState(PHOTO_RATIO);
  /** What a screen reader says of the text: a photo with no text is «Foto». */
  const withPhoto = (written: string) => {
    if (photoUri === undefined) return written;
    return written === ''
      ? t('chat.message.photoOnly')
      : t('chat.message.withPhoto', { text: written });
  };

  let label: string;
  let author: string | undefined;
  let time: string | undefined;
  if (item.kind === 'message') {
    const name = mine ? you : (item.message.author.name ?? t('chat.unknownAuthor'));
    time = dateTimeFormat(i18n.language, { timeStyle: 'short' }).format(
      new Date(item.message.sent_at),
    );
    const shown = hidden ? t('chat.message.hidden') : withPhoto(item.message.text);
    label = t('chat.message.label', { author: name, time, text: shown });
    if (moderation !== 'approved') label += `. ${moderationNoteLabel(t, moderation)}`;
    author = item.showAuthor && !mine ? name : undefined;
  } else {
    label = t(sending ? 'chat.message.sendingLabel' : 'chat.message.pendingLabel', {
      author: you,
      text: withPhoto(item.text),
    });
  }
  let text = item.kind === 'message' ? item.message.text : item.text;
  if (hidden) text = t('chat.message.hidden');

  return (
    <Animated.View style={[styles.column, mine ? styles.mine : styles.others, enter]}>
      {
        // Stryker disable next-line ConditionalExpression: `item.kind` only narrows the type; `author` is never set for a pending item.
        author !== undefined && item.kind === 'message' && (
          // A link cannot live inside the bubble, which is read as one element: it goes above it,
          // on the glass of the rows so it is legible over the whole scene (WCAG 1.4.3).
          <ActionSurface>
            <View style={styles.authorLink}>
              <UserName userId={item.message.author.id} name={author} textStyle={styles.author} />
            </View>
          </ActionSurface>
        )
      }
      <Bubble
        ref={bubble}
        testID={`chat-message-${item.key}`}
        accessible
        accessibilityLabel={label}
        accessibilityState={{ busy: sending }}
        {...reportProps}
        {...webFocusable}
        style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleOthers]}
      >
        <BubbleSkin surface={surface} sending={sending} styles={styles} />
        {photoUri !== undefined && (
          <Image
            testID="chat-message-photo"
            source={{ uri: photoUri }}
            // The bubble is read as one element, with «Foto» in its name: the image adds nothing.
            accessible={false}
            resizeMode="contain"
            onLoad={({ nativeEvent }) => {
              const ratio = loadedRatio(nativeEvent);
              if (ratio !== null) setPhotoRatio(ratio);
            }}
            style={[styles.photo, { aspectRatio: photoRatio }]}
          />
        )}
        {(text !== '' || photoUri === undefined) && (
          <Text selectable style={styles.body}>
            {text}
          </Text>
        )}
        {time !== undefined && <Text style={styles.meta}>{time}</Text>}
        {sending && (
          <View style={styles.status}>
            <SendingDot styles={styles} />
            <Text style={styles.statusText}>{t('chat.message.sending')}</Text>
          </View>
        )}
        <ModerationNote
          status={moderation}
          color={surface.secondaryText}
          style={styles.status}
          hiddenFromScreenReader
        />
      </Bubble>
      {reportableId && (
        <ContentMenu
          contentType={reportType}
          contentId={reportableId}
          reportRequest={reportRequest}
          hiddenFromScreenReader
        />
      )}
      {item.kind === 'pending' && problem !== '' && (
        <>
          <ProblemNote failed={failed} text={problem} styles={styles} />
          {onRetry && canRetry && (
            <ActionSurface>
              <QuietButton
                label={t('chat.message.retry')}
                onPress={() => {
                  onRetry(item.clientMessageId);
                  // The button goes away with the retry: the focus goes to the bubble, not nowhere.
                  if (bubble.current) moveFocusTo(bubble.current);
                }}
              />
            </ActionSurface>
          )}
          {onDiscard && failed && (
            <ActionSurface>
              <QuietButton
                label={t('chat.message.discard')}
                onPress={() => onDiscard(item.clientMessageId)}
              />
            </ActionSurface>
          )}
        </>
      )}
    </Animated.View>
  );
}

// Purely visual styles and motion values, all from theme tokens. They are left out of mutation
// testing on purpose: a changed padding, colour or distance is not behaviour a unit test should
// pin down (convencions/testing.md, «Mutation testing»). Behaviour stays in the JSX above.
// Stryker disable all
const ENTER_OFFSET = 8;
/** The photo is never narrower than this, so a bubble that is only a photo keeps a usable size. */
const PHOTO_MIN_WIDTH = 200;
const PULSE_LOW = 0.35;
const HIGHLIGHT_INSET = 18;

/**
 * Tinted glass for mine and plain glass for the others'. The corner on the side of the author is
 * smaller, like the tail of a speech bubble. Max 80 % of the column, which is capped on wide
 * screens by the list.
 */
function createStyles(
  { colors, radii, spacing, typography }: Theme,
  surface: BubbleSurface,
  reduceTransparency: boolean,
) {
  const meta = { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end' } as const;
  return StyleSheet.create({
    column: { width: '100%', gap: spacing.xs },
    mine: { alignItems: 'flex-end' },
    others: { alignItems: 'flex-start' },
    bubble: {
      maxWidth: '80%',
      overflow: 'hidden',
      borderWidth: 1,
      gap: spacing.xs,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radii.lg,
      borderColor: surface.border,
      backgroundColor: surface.background,
    },
    bubbleMine: {
      borderBottomRightRadius: radii.sm,
      boxShadow: `0 6px 16px ${colors.accentGlow}59`,
    },
    bubbleOthers: {
      borderBottomLeftRadius: radii.sm,
      boxShadow: `0 6px 16px ${colors.accentGlow}33`,
    },
    veil: { ...StyleSheet.absoluteFill, backgroundColor: surface.tint },
    line: {
      position: 'absolute',
      top: 0,
      height: 1,
      left: HIGHLIGHT_INSET,
      right: HIGHLIGHT_INSET,
    },
    author: { ...typography.caption, color: colors.text.primary },
    authorLink: { paddingHorizontal: spacing.md },
    body: { ...typography.body, color: surface.text },
    photo: {
      width: '100%',
      minWidth: PHOTO_MIN_WIDTH,
      maxHeight: PHOTO_MAX_HEIGHT,
      borderRadius: radii.md,
    },
    meta: { ...typography.caption, ...meta, color: surface.secondaryText },
    status: { ...meta, gap: spacing.xs },
    statusText: { ...typography.caption, color: surface.secondaryText },
    dot: {
      width: spacing.sm,
      height: spacing.sm,
      borderRadius: spacing.xs,
      backgroundColor: surface.secondaryText,
    },
    note: {
      maxWidth: '80%',
      flexDirection: 'row',
      alignItems: 'flex-start',
      borderWidth: 1,
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radii.md,
      borderColor: colors.surface.glassBorder,
      backgroundColor: rowSurface(colors.surface, reduceTransparency),
    },
    noteText: { ...typography.body, flexShrink: 1, color: colors.state.danger },
  });
}
// Stryker restore all
