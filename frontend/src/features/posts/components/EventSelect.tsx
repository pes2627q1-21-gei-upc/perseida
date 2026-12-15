import { CaretDown } from 'phosphor-react-native';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';

import { moveFocusTo } from '../../../shared/a11y/moveFocusTo';
import { iconSizes, useTheme } from '../../../shared/theme';

/** The list scrolls on its own past this height, so a long list does not push the form away. */
const LIST_MAX_HEIGHT = 240;

interface Props {
  /** The id of the event linked, or undefined for none. */
  value: string | undefined;
  onChange: (id: string | undefined) => void;
  events: { id: string; title: string }[];
}

interface OptionProps {
  label: string;
  checked: boolean;
  onPress: () => void;
}

function Option({ label, checked, onPress }: OptionProps) {
  const { colors, radii, spacing, touch, typography } = useTheme();

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      onPress={onPress}
      style={{
        minHeight: touch.min,
        justifyContent: 'center',
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        borderRadius: radii.md,
        borderWidth: checked ? 2 : 1,
        borderColor: checked ? colors.focusRing : colors.surface.glassBorder,
        backgroundColor: colors.surface.onGlass,
      }}
    >
      <Text style={[typography.bodyStrong, { color: colors.text.primary }]}>{label}</Text>
    </Pressable>
  );
}

/**
 * Dropdown to link a post to an event (TG-943): a closed field that shows the choice and, open,
 * a list below it with «no event» and the events. Choosing closes it; on the web Escape too.
 */
export function EventSelect({ value, onChange, events }: Props) {
  const { t } = useTranslation();
  const { colors, radii, spacing, touch, typography } = useTheme();
  const [open, setOpen] = useState(false);

  const buttonRef = useRef<ComponentRef<typeof View>>(null);

  // Escape closes the open list on the web (WCAG 2.1.2); only while open, so the key stays free.
  // It listens on keyup in capture and stops the event: the Modal of react-native-web closes on
  // the Escape keyup (bubbling), and it would close the whole modal and lose the text.
  useEffect(() => {
    if (!open || Platform.OS !== 'web') return;
    const onKey = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key !== 'Escape') return;
      keyEvent.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('keyup', onKey, true);
    return () => window.removeEventListener('keyup', onKey, true);
  }, [open]);

  // Back to the button when the list closes, or the screen reader starts again from the top.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !open && Platform.OS !== 'web' && buttonRef.current) {
      moveFocusTo(buttonRef.current);
    }
    wasOpen.current = open;
  }, [open]);

  const chosen = events.find((event) => event.id === value);
  const label = chosen ? chosen.title : t('feed.compose.noEventSelected');

  const choose = (id: string | undefined) => {
    onChange(id);
    setOpen(false);
  };

  return (
    <View style={{ gap: spacing.sm }}>
      <Pressable
        ref={buttonRef}
        accessibilityRole="button"
        accessibilityLabel={`${t('feed.compose.eventLabel')}: ${label}`}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((current) => !current)}
        style={{
          minHeight: touch.min,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: spacing.sm,
          paddingHorizontal: spacing.md,
          paddingVertical: spacing.sm,
          borderRadius: radii.md,
          borderWidth: open ? 2 : 1,
          borderColor: open ? colors.focusRing : colors.surface.glassBorder,
          backgroundColor: colors.surface.onGlass,
        }}
      >
        <Text style={[typography.body, { flex: 1, color: colors.text.primary }]}>{label}</Text>
        <CaretDown size={iconSizes.md} color={colors.text.primary} aria-hidden />
      </Pressable>
      {open && (
        <View accessibilityRole="radiogroup" accessibilityLabel={t('feed.compose.eventLabel')}>
          <ScrollView
            nestedScrollEnabled
            style={{ maxHeight: LIST_MAX_HEIGHT }}
            contentContainerStyle={{ gap: spacing.sm }}
          >
            <Option
              label={t('feed.compose.noEvent')}
              checked={value === undefined}
              onPress={() => choose(undefined)}
            />
            {events.map((event) => (
              <Option
                key={event.id}
                label={event.title}
                checked={event.id === value}
                onPress={() => choose(event.id)}
              />
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );
}
