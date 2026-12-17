import { useEffect, useState } from 'react';
import { AppState, Button, ScrollView, Text, TextInput } from 'react-native';
import { readSession } from './api';
import { iosProtection } from './ios';
import { pairDevice, synchronize } from './sync';
import { enableBackgroundSync } from './background';

export default function IOSScreen() {
  const [paired, setPaired] = useState(false);
  const [code, setCode] = useState('');
  const [status, setStatus] = useState<Awaited<ReturnType<NonNullable<typeof iosProtection>['status']>>>();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function update() {
    setPaired(!!await readSession());
    setStatus(await iosProtection?.status());
  }
  useEffect(() => {
    const refresh = () => void synchronize().catch(error => {
      setMessage(error instanceof Error ? error.message : 'Synchronization failed.');
    }).finally(() => update().catch(() => setMessage('Could not read device state.')));
    const initial = setTimeout(refresh, 0);
    const listener = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    return () => { clearTimeout(initial); listener.remove(); };
  }, []);
  useEffect(() => {
    if (paired) void enableBackgroundSync().catch(() => undefined);
  }, [paired]);
  async function run(task: () => Promise<unknown> | undefined) {
    setBusy(true);
    setMessage('');
    try { await task(); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Action failed.'); }
    finally { await update().catch(() => undefined); setBusy(false); }
  }
  if (!iosProtection) return <Text>Install the signed Guardly iOS development build.</Text>;
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ padding: 20, gap: 16 }}>
      <Text accessibilityRole="header">Guardly Child</Text>
      {paired ? <>
        <Text>Screen Time {status?.authorized ? 'authorized' : 'authorization required'}</Text>
        <Button title="Authorize Screen Time" disabled={busy} onPress={() => void run(() => iosProtection?.authorize())} />
        <Button title="Choose apps" disabled={busy || !status?.authorized} onPress={() => void run(() => iosProtection?.selectApps())} />
        <Button title="Sync now" disabled={busy} onPress={() => void run(synchronize)} />
        <Text>{status?.policyValid ? `Cached policy v${JSON.parse(status.policy ?? '{}').policyVersion}` : 'Waiting for a current policy'}</Text>
        <Text>Share a selection ID with your parent to use it in an iOS app rule. Sync after saving a selection.</Text>
        {status?.selectionIDs.map(id => <Text key={id} selectable>{id}</Text>)}
        {status?.reasons.map(reason => <Text key={reason}>{reason}</Text>)}
      </> : <>
        <TextInput placeholder="Pairing code" value={code} onChangeText={setCode} autoCapitalize="characters" />
        <Button title="Pair device" disabled={busy || !code.trim()} onPress={() => void run(async () => {
          await pairDevice(code.trim(), 'iOS device');
          await synchronize();
        })} />
      </>}
      {!!message && <Text accessibilityRole="alert">{message}</Text>}
    </ScrollView>
  );
}
