import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:lalao_mobile/screens/auth/login_screen.dart';
import 'package:lalao_mobile/services/auth_session_service.dart';

void main() {
  testWidgets('Redesigned LoginScreen shows Google, Playsole, Email/Password, and Create Account with zero JWT inputs', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: LoginScreen()));
    await tester.pump();

    expect(find.text('Continue with Google'), findsOneWidget);
    expect(find.text('Sign in with Playsole'), findsOneWidget);
    expect(find.text('Email Address'), findsOneWidget);
    expect(find.text('Password'), findsOneWidget);
    expect(find.text('Create Account'), findsOneWidget);

    // Ensure no raw JWT input or technical segmented selector exists
    expect(find.textContaining('JWT'), findsNothing);
    expect(find.byType(SegmentedButton<LalaoAuthProvider>), findsNothing);
  });

  testWidgets('LoginScreen toggles to Create Account mode cleanly', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: LoginScreen()));
    await tester.pump();

    await tester.ensureVisible(find.text('Create Account'));
    await tester.tap(find.text('Create Account'));
    await tester.pump();

    expect(find.text('Create your Lalao account'), findsOneWidget);
    expect(find.text('Full Name'), findsOneWidget);
  });

  test('AuthSessionService.buildPlaysoleAuthUri points to production Lalao Playsole login', () {
    final uri = AuthSessionService.buildPlaysoleAuthUri();
    expect(uri.scheme, 'https');
    expect(uri.host, 'www.lalao.website');
    expect(uri.queryParameters['provider'], 'playsole');
  });
}
