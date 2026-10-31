// The refund form: the amount (comma or dot), "Full amount", an optional reason, and
// "Refund x €", enabled only for an amount the reducer will take. The checks are the domain's
// (parseMoneyInput, validateRefundAmount via checkAmount), so the button and the reducer can
// never disagree. The server still has the last word (409 when someone refunded meanwhile).
import { formatCents, type Cents } from '@mensa/domain';
import { moneyLocaleFor, pickLanguage, useTranslation } from '@mensa/i18n';
import { Button, useTheme } from '@mensa/ui';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { amountInputText, checkAmount } from './detail';
import { REASON_MAX } from './intentStore';

// The visible labels, which the fields name as their labels on Android (labelFor).
const AMOUNT_LABEL_ID = 'refund-amount-label';
const REASON_LABEL_ID = 'refund-reason-label';

interface RefundFormProps {
  /** What the server last said can still be refunded. */
  refundable: Cents;
  /** Every change of the field: the amount when it is a valid one, else null. */
  onAmount: (amount: Cents | null) => void;
  /** "Refund x €" with the reason (null when empty). */
  onSubmit: (note: string | null) => void;
}

export function RefundForm({ refundable, onAmount, onSubmit }: RefundFormProps) {
  const { t, i18n } = useTranslation();
  const { colors, spacing, type } = useTheme();
  const language = pickLanguage([i18n.language]);
  const locale = moneyLocaleFor(language);
  const [text, setText] = useState('');
  const [reason, setReason] = useState('');
  const check = checkAmount(text, refundable);
  const refundableText = formatCents(refundable, locale);

  function change(value: string) {
    setText(value);
    const next = checkAmount(value, refundable);
    onAmount(next.kind === 'ok' ? next.amountCents : null);
  }

  // The sentence under the field when the text is not a valid amount; none while empty.
  const error =
    check.kind === 'invalid'
      ? t('till.refunds.form.error.invalid')
      : check.kind === 'zero'
        ? t('till.refunds.form.error.zero')
        : check.kind === 'exceeds'
          ? t('till.refunds.form.error.exceeds', { amount: refundableText })
          : null;
  const amount = check.kind === 'ok' ? formatCents(check.amountCents, locale) : null;
  const note = reason.trim();

  const inputStyle = {
    color: colors.onSurface,
    paddingHorizontal: spacing.lg,
    fontSize: type.bodyLarge.fontSize,
  };

  return (
    <View style={{ gap: spacing.md }}>
      <Text accessibilityRole="header" style={[type.titleLarge, { color: colors.onSurface }]}>
        {t('till.refunds.form.title')}
      </Text>
      <Text nativeID={AMOUNT_LABEL_ID} style={[type.titleMedium, { color: colors.onSurface }]}>
        {t('till.refunds.form.amountLabel')}
      </Text>
      <View style={[styles.amountRow, { gap: spacing.md }]}>
        <TextInput
          value={text}
          onChangeText={change}
          // VoiceOver reads accessibilityLabel; TalkBack reads the label it is pointed at.
          accessibilityLabel={t('till.refunds.form.amountLabel')}
          accessibilityLabelledBy={AMOUNT_LABEL_ID}
          placeholder={t('till.refunds.form.amountPlaceholder')}
          placeholderTextColor={colors.onSurfaceVariant}
          // Digits with a decimal sign. "decimal-pad" shows the comma or the dot of the
          // keyboard's language; both are accepted.
          keyboardType="decimal-pad"
          autoComplete="off"
          autoCorrect={false}
          style={[
            styles.input,
            styles.amountInput,
            inputStyle,
            { borderColor: error === null ? colors.outline : colors.error },
          ]}
        />
        <View style={styles.full}>
          <Button
            variant="outlined"
            label={t('till.refunds.form.full')}
            hint={t('till.refunds.form.fullHint', { amount: refundableText })}
            onPress={() => change(amountInputText(refundable, language))}
          />
        </View>
      </View>
      {error !== null ? (
        // Read out when it appears (Android live region, iOS alert role).
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={[type.bodyMedium, { color: colors.error }]}
        >
          {error}
        </Text>
      ) : (
        amount !== null && (
          // What the till will send, in the app's money format: "1.5" reads back as "€1.50".
          <Text style={[type.bodyMedium, { color: colors.onSurfaceVariant }]}>
            {t('till.refunds.form.parsed', { amount })}
          </Text>
        )
      )}

      <Text nativeID={REASON_LABEL_ID} style={[type.titleMedium, { color: colors.onSurface }]}>
        {t('till.refunds.form.reasonLabel')}
      </Text>
      <TextInput
        value={reason}
        onChangeText={setReason}
        accessibilityLabel={t('till.refunds.form.reasonLabel')}
        accessibilityLabelledBy={REASON_LABEL_ID}
        placeholder={t('till.refunds.form.reasonPlaceholder')}
        placeholderTextColor={colors.onSurfaceVariant}
        // The API's limit; the field stops there instead of the server refusing the body.
        maxLength={REASON_MAX}
        style={[styles.input, inputStyle, { borderColor: colors.outline }]}
      />
      <Text style={[type.labelMedium, { color: colors.onSurfaceVariant }]}>
        {t('till.refunds.form.reasonCount', { count: reason.length, max: REASON_MAX })}
      </Text>

      <Button
        large
        label={
          amount === null
            ? t('till.refunds.form.submitEmpty')
            : t('till.refunds.form.submit', { amount })
        }
        disabled={check.kind !== 'ok'}
        onPress={() => onSubmit(note === '' ? null : note)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 56, borderWidth: 1, borderRadius: 4 },
  amountRow: { flexDirection: 'row', alignItems: 'center' },
  amountInput: { flex: 1, fontVariant: ['tabular-nums'] },
  full: { minWidth: 180 },
});
