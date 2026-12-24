import { useCallback, useEffect, useState } from 'react';
import {
  AppState, Platform, Button, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import IOSScreen from './IOSScreen';
import { readSession } from './api';
import { enableBackgroundSync } from './background';
import { protection, type Policy, type Status } from './protection';
import { pairDevice, synchronize } from './sync';

export default function App() {
  return Platform.OS === "ios" ? <IOSScreen /> : <AndroidScreen />;
}

function AndroidScreen() {
  const [paired, setPaired] = useState<boolean | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('Android device');
  const [status, setStatus] = useState<Status>();
  const [message, setMessage] = useState('');
  const [syncMessage, setSyncMessage] = useState('Waiting to synchronize');
  const [pending, setPending] = useState(false);
  const [page, setPage] = useState<'home' | 'setup'>('home');

  const inspect = useCallback(async () => {
    setPaired(Boolean(await readSession()));
    if (protection) setStatus(await protection.status());
  }, []);

  const refresh = useCallback(async () => {
    try {
      await synchronize();
      setSyncMessage(`Last checked at ${new Date().toLocaleTimeString()}`);
    } catch (error) {
      setSyncMessage(error instanceof Error ? error.message : 'Could not synchronize. Guardly will retry.');
    } finally {
      await inspect().catch(() => setMessage('Device state could not be loaded.'));
    }
  }, [inspect]);

  useEffect(() => {
    if (!protection) return;
    const initialSync = setTimeout(() => void refresh(), 0);
    const listener = AppState.addEventListener('change', (state) => { if (state === 'active') void refresh(); });
    const syncTimer = setInterval(() => { if (AppState.currentState === 'active') void refresh(); }, 30_000);
    const statusTimer = setInterval(() => {
      if (AppState.currentState === 'active') void protection?.status().then(setStatus).catch(() => undefined);
    }, 3000);
    return () => { clearTimeout(initialSync); listener.remove(); clearInterval(syncTimer); clearInterval(statusTimer); };
  }, [refresh]);

  useEffect(() => {
    if (paired) void enableBackgroundSync().catch(() => setMessage('Automatic background sync is unavailable. Open Guardly to sync.'));
  }, [paired]);

  const act = async (operation: () => Promise<void> | undefined) => {
    setMessage('');
    setPending(true);
    try { await operation(); await inspect(); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'This action could not be completed.'); }
    finally { setPending(false); }
  };

  const policy: Policy | null = status?.policy ? JSON.parse(status.policy) : null;
  const usage: Record<string, number> = JSON.parse(status?.usageByApp ?? '{}');
  return (
    <SafeAreaView style={styles.shell}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Guardly Child</Text>
        {!protection ? <Text>Install the Guardly Android development build to pair and use device protection.</Text>
          : paired === null ? <Text>Loading device state…</Text>
          : !paired ? <View style={styles.card}>
            <Text style={styles.heading}>Pair this device</Text>
            {syncMessage.includes('session ended') && <Text accessibilityRole="alert">{syncMessage}</Text>}
            <Text>Ask your parent for the pairing code from their Guardly dashboard.</Text>
            <TextInput accessibilityLabel="Device name" value={name} onChangeText={setName} maxLength={100} style={styles.input} />
            <TextInput accessibilityLabel="Pairing code" placeholder="Pairing code" value={code} onChangeText={setCode}
              autoCapitalize="characters" autoCorrect={false} maxLength={32} style={styles.input} />
            <Button title="Pair device" disabled={pending || !code.trim() || !name.trim()} onPress={() => void act(async () => {
              await pairDevice(code.trim(), name.trim());
              setCode('');
              setPage('setup');
              await refresh();
            })} />
          </View> : <>
            <View style={styles.navigation}>
              <Button title="Overview" onPress={() => setPage('home')} />
              <Button title="Protection setup" onPress={() => setPage('setup')} />
            </View>
            {page === 'setup' ? <View style={styles.card}>
              <Text style={styles.heading}>Protection setup</Text>
              {status?.deviceOwner ? <Text>Managed app blocking. Your parent applies app blocks from the dashboard.</Text> : <>
              <Text>Usage access measures time spent in apps. Guardly shares usage summaries and blocked attempts with your parent.</Text>
              {status && (status.usage ? <Text>Usage access granted</Text> :
                <Button title="Grant usage access" onPress={() => void act(() => protection?.openPermission('usage'))} />)}
              <Text>Display over other apps lets Guardly show a restriction notice when an app is blocked or its time runs out.</Text>
              {status && (status.overlay ? <Text>Display permission granted</Text> :
                <Button title="Grant display permission" onPress={() => void act(() => protection?.openPermission('overlay'))} />)}
              <Button title={status?.usageRunning ? 'Screen-time service running' : 'Start screen-time protection'}
                disabled={!status?.usage || status.usageRunning} onPress={() => void act(() => protection?.startUsage())} />
              </>}
              <Text>Android asks for VPN consent so Guardly can check DNS requests against your parent&apos;s website rules.</Text>
              <Button title={status?.vpnRunning ? 'Website protection running' : 'Start website protection'}
                disabled={status?.vpnRunning} onPress={() => void act(() => protection?.startVpn())} />
            </View> : <>
              <View style={styles.card}>
                <Text style={styles.heading}>Screen time remaining</Text>
                <Text>{policy && status ? status.remainingSeconds == null ? 'No daily limit set'
                  : `${Math.ceil(status.remainingSeconds / 60)} minutes` : 'Waiting for a current policy'}</Text>
                <Text>App protection {status?.deviceOwner
                  ? policy?.tier === 'DEVICE_OWNER' ? 'managed by Android' : 'waiting for managed pairing'
                  : status?.usage && status.overlay && status.usageRunning ? 'on' : 'off'}</Text>
                <Text>Website protection {status?.vpnRunning ? 'on' : 'off'}</Text>
              </View>
              <View style={styles.card}>
                <Text style={styles.heading}>Restrictions</Text>
                {!policy || !status ? <Text>No current policy available</Text> : <>
                  <Text>{status.activeSchedules.length ? `Active schedules: ${status.activeSchedules.join(', ')}` : 'No active schedules'}</Text>
                  {policy.payload.schedules.map((rule, index) => <Text key={index}>{rule.name} · {rule.days.join(', ')} · {rule.start}–{rule.end}</Text>)}
                  {policy.payload.appRules.map((rule, index) => <Text key={index}>{rule.pkg} · {rule.action}{rule.limitSeconds ? ` · ${rule.limitSeconds / 60} minutes` : ''}</Text>)}
                  {policy.payload.dns.blocked.map((rule) => <Text key={rule.domain}>{rule.domain}{rule.includeSubdomains ? ' and subdomains' : ''}</Text>)}
                  {!policy.payload.dns.blocked.length && <Text>No parent-configured blocked websites</Text>}
                </>}
              </View>
              {!status?.deviceOwner && <View style={styles.card}>
                <Text style={styles.heading}>App usage this policy day</Text>
                {!Object.keys(usage).length ? <Text>No usage recorded yet</Text>
                  : Object.entries(usage).sort((a, b) => b[1] - a[1]).map(([pkg, milliseconds]) =>
                    <Text key={pkg}>{pkg} · {Math.floor(milliseconds / 1000)} seconds</Text>)}
              </View>}
            </>}
            <View style={styles.card}>
              <Text style={styles.heading}>Device synchronization</Text>
              <Text>{policy ? `Policy version ${policy.policyVersion}${status?.policyValid ? '' : ' · stale, cached rules in use'}` : 'No policy cached'}</Text>
              <Text>{syncMessage}</Text>
              {!!status?.managedWarnings?.length && <Text>Some managed rules could not be applied. See the parent dashboard for details.</Text>}
              <Button title="Sync now" disabled={pending} onPress={() => void act(refresh)} />
            </View>
          </>}
        {!!message && <Text accessibilityRole="alert" style={styles.error}>{message}</Text>}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1, backgroundColor: '#f2f4f7' },
  content: { padding: 20, paddingTop: 48, gap: 14 },
  title: { fontSize: 28, fontWeight: '700', color: '#182335' },
  heading: { fontSize: 17, fontWeight: '600', color: '#182335' },
  navigation: { flexDirection: 'row', gap: 12 },
  card: { padding: 16, gap: 12, borderRadius: 8, backgroundColor: '#ffffff' },
  input: { borderWidth: 1, borderColor: '#a0adbf', borderRadius: 6, padding: 10, color: '#182335' },
  error: { color: '#9b1c1c' },
});
