import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

test('Web Issue A: MessagesView uses responsive two-column desktop layout and single-screen mobile layout', () => {
  const messagesSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/messages/MessagesView.tsx'),
    'utf8',
  );
  const appSrc = fs.readFileSync(path.join(ROOT, 'src/App.tsx'), 'utf8');

  // Must NOT early-return ChatModal exclusively on all viewports
  assert.doesNotMatch(messagesSrc, /if\s*\(activeChatId\)\s*\{\s*return\s*\(/);

  // Must have the responsive two-column shell and active chat pane
  assert.match(messagesSrc, /id="messages-responsive-shell"/);
  assert.match(messagesSrc, /id="messages-active-chat-pane"/);
  assert.match(messagesSrc, /hidden lg:flex/);

  // App.tsx must allow wide container for messages tab on desktop
  assert.match(appSrc, /activeTab === 'messages'\s*\?\s*'max-w-\[1160px\]'/);
});

test('Flutter Issue B: AuthGate and LoginScreen transition authenticated users to MainNavigationScreen without trapping on Welcome Back', () => {
  const mainDart = fs.readFileSync(
    path.join(ROOT, 'mobile-app/lib/main.dart'),
    'utf8',
  );
  const loginDart = fs.readFileSync(
    path.join(ROOT, 'mobile-app/lib/screens/auth/login_screen.dart'),
    'utf8',
  );
  const authServiceDart = fs.readFileSync(
    path.join(ROOT, 'mobile-app/lib/services/auth_session_service.dart'),
    'utf8',
  );

  // AuthGate exists, listens to Firebase authStateChanges, and provides Retry on transient error
  assert.match(mainDart, /class AuthGate extends StatefulWidget/);
  assert.match(mainDart, /authStateChanges\(\)/);
  assert.match(mainDart, /const Text\('Retry'\)/);
  assert.match(mainDart, /MainNavigationScreen\(\)/);

  // LoginScreen uses onAuthenticated / pushAndRemoveUntil and wraps FCM in non-blocking try/catch
  assert.match(loginDart, /pushAndRemoveUntil/);
  assert.match(loginDart, /widget\.onAuthenticated/);

  // AuthSessionService recovers live Firebase user session on restart
  assert.match(authServiceDart, /fb_auth\.FirebaseAuth\.instance\.currentUser/);
});
