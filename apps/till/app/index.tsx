// Home ("/"), only reachable when signed in (see the guard in app/_layout.tsx): the cashier's
// menu on the left, the basket being rung up on the right, the till's top bar above.
// "Ring up" starts the order intent (src/order); this screen hosts its effects, because it
// stays mounted under the QR screen for as long as the cashier is signed in.
import { mensasQuery } from '@mensa/api';
import { pickLanguage, useTranslation } from '@mensa/i18n';
import { orderStatus } from '@mensa/tokens';
import { Button, StateMessage, useTheme } from '@mensa/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useReducer } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, sessionStore } from '@/api';
import { basketReducer, EMPTY_BASKET, pricedLines } from '@/menu/basket';
import { BasketPanel } from '@/menu/BasketPanel';
import { myMensa, tillName } from '@/menu/mensa';
import { MenuPanel } from '@/menu/MenuPanel';
import { RingUpNotice } from '@/menu/RingUpNotice';
import { TopBar } from '@/menu/TopBar';
import { flowOrderId } from '@/order/intent';
import { discardOrder, retryOrder, ringUp, useOrderIntent } from '@/order/useOrderIntent';
import { useSession } from '@/session/useSession';

/**
 * How long a loaded menu counts as fresh: one hour. Menus and prices change at most once a
 * day, so the till asks again at most hourly (on the next mount or browser-tab focus after
 * that), not on every screen visit. A price that is an hour old only affects what the till
 * shows: the server prices the order itself on POST /orders.
 */
const MENU_STALE_MS = 60 * 60 * 1000;

export default function Menu() {
  const { t, i18n } = useTranslation();
  const { colors, spacing, type } = useTheme();
  // i18n.language is a plain string to TypeScript; pickLanguage turns it into 'de' | 'en'.
  // useTranslation re-renders this screen on a language switch, so names and money follow.
  const language = pickLanguage([i18n.language]);
  const session = useSession();
  // Every mensa with its tills and menu; the same cache key in every app (['mensas']).
  const mensas = useQuery({ ...mensasQuery(api), staleTime: MENU_STALE_MS });
  // The basket lives in this screen: signing out unmounts it, so the next cashier starts empty.
  const [basket, dispatch] = useReducer(basketReducer, EMPTY_BASKET);
  const router = useRouter();
  // The order intent: POST /orders while `creating`, then the QR screen. The basket is emptied
  // only once the order EXISTS: after a lost answer it must still be there, so "Discard"
  // returns to it and the cashier can ring it up again.
  const flow = useOrderIntent(session.status === 'signedIn' ? session.username : '', () =>
    dispatch({ type: 'clear' }),
  );
  const locked = flow.kind === 'creating' || flow.kind === 'failed';
  // The order the flow still shows (open, paying, paid, expired, or resuming), if any.
  const shownOrderId = flowOrderId(flow);

  // The guard only renders this screen while signed in; this check is for TypeScript, and
  // covers the one render in which sign out has happened and the guard has not yet acted.
  if (session.status !== 'signedIn') return null;
  const { user } = session.session;
  const mensa = mensas.data === undefined ? null : myMensa(mensas.data, user);

  function body() {
    if (mensas.isPending) {
      return (
        <View style={[styles.center, { gap: spacing.lg }]}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[type.bodyLarge, { color: colors.onSurfaceVariant }]}>
            {t('till.menu.loading')}
          </Text>
        </View>
      );
    }
    if (mensas.isError) {
      return (
        <StateMessage
          icon="cloud-off"
          title={t('till.menu.loadFailed')}
          hint={t('till.menu.loadFailedHint')}
        >
          <View style={styles.retry}>
            <Button label={t('common.retry')} onPress={() => void mensas.refetch()} />
          </View>
        </StateMessage>
      );
    }
    if (mensa === null) {
      // Signed in, but not as a cashier of a mensa the server lists: nothing to sell here.
      return (
        <StateMessage
          icon="point-of-sale"
          title={t('till.menu.notSetUp')}
          hint={t('till.menu.notSetUpHint')}
        />
      );
    }
    return (
      // Landscape, two panes side by side: flex 2 and flex 1 split the width two thirds to one.
      <View style={styles.panes}>
        <View style={styles.menu}>
          <MenuPanel
            items={mensa.menu}
            basket={basket}
            language={language}
            locked={locked}
            onAdd={(itemId) => dispatch({ type: 'add', itemId })}
          />
        </View>
        <View style={styles.basket}>
          <BasketPanel
            basket={basket}
            lines={pricedLines(basket, mensa.menu)}
            language={language}
            dispatch={dispatch}
            onRingUp={(order) => ringUp(order.items)}
            locked={locked}
            busy={flow.kind === 'creating'}
            notice={
              flow.kind === 'failed' ? (
                <RingUpNotice reason={flow.reason} onRetry={retryOrder} onDiscard={discardOrder} />
              ) : undefined
            }
          />
        </View>
      </View>
    );
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.surface }]}>
      <TopBar
        // Until the menu is loaded, the server's display name says the same ("Mensa am Campus,
        // Kasse 1"); then the mensa's and the till's own names.
        title={mensa?.name ?? user.displayName}
        subtitle={mensa === null ? null : tillName(mensa, user.tillId)}
        action={{ label: t('session.signOut'), onPress: () => void sessionStore.signOut() }}
        // Not while an order is being created or has failed: the basket's notice is the
        // cashier's next step, and the refunds screen would hide it.
        secondary={
          locked
            ? undefined
            : { label: t('till.refunds.open'), onPress: () => router.push('/refunds') }
        }
      />
      {shownOrderId !== null && (
        // Only reachable on the web (the browser's Back button): on Android and iOS the order
        // screen cannot be left except through "New order" / "Cancel order". The flow still
        // holds the order (and the reducer takes RING_UP only when idle), so the cashier gets a
        // way back to it instead of a Ring up button that does nothing.
        <View
          style={[
            styles.stillOpen,
            { backgroundColor: colors.secondaryContainer, padding: spacing.md, gap: spacing.md },
          ]}
        >
          <Text
            style={[type.bodyLarge, styles.stillOpenText, { color: colors.onSecondaryContainer }]}
          >
            {t('till.ringUp.stillShown', {
              id: shownOrderId,
              // Resuming: not read yet, so no status word to give.
              status: 'order' in flow ? t(orderStatus[flow.kind].labelKey) : '…',
            })}
          </Text>
          <View style={styles.showOrder}>
            <Button
              label={t('till.ringUp.showOrder')}
              onPress={() => router.push(`/order/${shownOrderId}`)}
            />
          </View>
        </View>
      )}
      {body()}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  retry: { alignSelf: 'center', minWidth: 200 },
  panes: { flex: 1, flexDirection: 'row' },
  menu: { flex: 2 },
  basket: { flex: 1 },
  stillOpen: { flexDirection: 'row', alignItems: 'center' },
  stillOpenText: { flex: 1 },
  showOrder: { minWidth: 200 },
});
