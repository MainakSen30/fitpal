import React from 'react';
import { Redirect } from 'expo-router';
import { getRootIndexRedirect } from '../src/lib/root-navigation-policy';
import { resolveSessionGateBoundary, useSessionSnapshot } from '../src/lib/session';
import { UNAUTHENTICATED_ENTRY } from '../src/lib/welcome';

export default function Index() {
  const boundary = resolveSessionGateBoundary(useSessionSnapshot());
  // Signed-out users land on the welcome route, which shows the intro once and
  // then the authentication choice. Existing session policy still decides the
  // product routes and every restricted/unresolved state.
  if (boundary.kind === 'unauthenticated') {
    return <Redirect href={UNAUTHENTICATED_ENTRY} />;
  }
  const redirect = getRootIndexRedirect(boundary.kind);
  if (redirect) return <Redirect href={redirect} />;
  // restricted/unresolved/loading/error: SessionGate renders the appropriate shell.
  return null;
}
