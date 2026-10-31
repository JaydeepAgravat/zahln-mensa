// The route guard: renders its children only for a signed-in finance user. Anyone else is sent
// to /login, with the page they asked for in the navigation state, so the login can bring them
// back there (src/session/returnPath.ts).
//
// The same idea as Expo Router's <Stack.Protected guard={…}> in the Expo apps, written by hand:
// react-router's declarative mode has no guard component, and a component that renders
// <Navigate> instead of its children is the pattern its docs show.
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { hasDashboardAccess } from '../session/access';
import { useSession } from '../session/useSession';

export function RequireFinance({ children }: { children: ReactNode }) {
  const session = useSession();
  const location = useLocation();
  // Only for the moment after start until restore() has decided (it finds no user in memory
  // and says "signed out" at once); drawing the login for one frame would be a flash.
  if (session.status === 'restoring') return null;
  if (session.status === 'signedIn' && hasDashboardAccess(session.session)) return children;
  // replace: the protected URL does not stay in the history, so Back after the login does not
  // bounce through the guard again.
  return (
    <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />
  );
}
