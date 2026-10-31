// Home ("/"), only reachable when signed in (see the guard in app/_layout.tsx): the cashier's
// menu on the left, the basket being rung up on the right, the till's top bar above.
import { mensasQuery, type CreateOrder } from '@mensa/api';
import { pickLanguage, useTranslation } from '@mensa/i18n';
import { Button, StateMessage, useTheme } from '@mensa/ui';
import { useQuery } from '@tanstack/react-query';
import { useReducer } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, sessionStore } from '@/api';
import { basketReducer, EMPTY_BASKET, pricedLines } from '@/menu/basket';
import { BasketPanel } from '@/menu/BasketPanel';
import { myMensa, tillName } from '@/menu/mensa';
import { MenuPanel } from '@/menu/MenuPanel';
import { TopBar } from '@/menu/TopBar';
import { useSession } from '@/session/useSession';

/**
 * How long a loaded menu counts as fresh: one hour. Menus and prices change at most once a
 * day, so the till asks again at most hourly (on the next mount or browser-tab focus after
 * that), not on every screen visit. A price that is an hour old only affects what the till
 * shows: the server prices the order itself on POST /orders.
 */
const MENU_STALE_MS = 60 * 60 * 1000;

/**
 * "Ring up" hands over the order body. Creating the order on the server (POST /orders with an
 * idempotency key) and showing its QR code are the next step, which replaces this handler;
 * here it leaves the basket as it is.
 */
const ringUp: (order: CreateOrder) => void = () => undefined;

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
            onAdd={(itemId) => dispatch({ type: 'add', itemId })}
          />
        </View>
        <View style={styles.basket}>
          <BasketPanel
            basket={basket}
            lines={pricedLines(basket, mensa.menu)}
            language={language}
            dispatch={dispatch}
            onRingUp={ringUp}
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
        onSignOut={() => void sessionStore.signOut()}
      />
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
});
