import React from 'react';
import { Redirect } from 'expo-router';
import { getRootIndexRedirect } from '../src/lib/root-navigation-policy';
import { resolveSessionGateBoundary, useSessionSnapshot } from '../src/lib/session';

export default function Index() {
  const boundary = resolveSessionGateBoundary(useSessionSnapshot());
  const redirect = getRootIndexRedirect(boundary.kind);
  if (redirect) return <Redirect href={redirect} />;
  // restricted/unresolved/loading/error: SessionGate renders the appropriate shell.
  return null;
}
