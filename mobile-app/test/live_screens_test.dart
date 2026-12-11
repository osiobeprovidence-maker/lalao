import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:lalao_mobile/screens/main/feed_screen.dart';
import 'package:lalao_mobile/screens/main/explore_screen.dart';
import 'package:lalao_mobile/screens/main/notifications_screen.dart';
import 'package:lalao_mobile/services/lalao_repository.dart';

class _FakeLiveRepo extends LalaoRepository {
  final List<LivePost> feedPosts;
  final bool shouldThrow;
  final LiveSearchResult searchResult;
  final List<Map<String, dynamic>> notifications;

  _FakeLiveRepo({
    this.feedPosts = const [],
    this.shouldThrow = false,
    this.searchResult = const LiveSearchResult(isEmpty: true),
    this.notifications = const [],
  });

  @override
  Future<List<LivePost>> fetchFeed({
    String feedTab = 'for_you',
    double? latitude,
    double? longitude,
    int? radiusKm,
  }) async {
    if (shouldThrow) throw Exception('network error');
    return feedPosts;
  }

  @override
  Future<LiveSearchResult> search(String query) async {
    if (shouldThrow) throw Exception('search error');
    return searchResult;
  }

  @override
  Future<List<Map<String, dynamic>>> fetchNotifications() async {
    if (shouldThrow) throw Exception('notif error');
    return notifications;
  }
}

void main() {
  testWidgets('FeedScreen renders live posts and 40-word Read more preview', (tester) async {
    final longText = List.generate(55, (i) => 'word${i + 1}').join(' ');
    final repo = _FakeLiveRepo(
      feedPosts: [
        LivePost(
          id: 'p1',
          text: longText,
          createdAt: '1m ago',
          likesCount: 5,
          commentsCount: 2,
          author: const LiveAuthor(
            id: 'u1',
            name: 'Providence',
            username: 'providence',
            avatar: '',
          ),
        ),
      ],
    );

    await tester.pumpWidget(MaterialApp(home: FeedScreen(repository: repo)));
    await tester.pumpAndSettle();

    expect(find.text('Providence'), findsOneWidget);
    expect(find.text('Read more · 55 words'), findsOneWidget);
  });

  testWidgets('FeedScreen displays error state with Retry on backend failure', (tester) async {
    final repo = _FakeLiveRepo(shouldThrow: true);
    await tester.pumpWidget(MaterialApp(home: FeedScreen(repository: repo)));
    await tester.pumpAndSettle();

    expect(find.text('Retry'), findsOneWidget);
  });

  testWidgets('ExploreScreen renders empty prompt before search', (tester) async {
    final repo = _FakeLiveRepo();
    await tester.pumpWidget(MaterialApp(home: ExploreScreen(repository: repo)));
    await tester.pumpAndSettle();

    expect(find.text('Universal Search'), findsOneWidget);
  });

  testWidgets('NotificationsScreen renders live notifications and empty state', (tester) async {
    final repo = _FakeLiveRepo(
      notifications: [
        {'title': 'New Reply', 'message': 'Emerie replied to your post', 'read': false},
      ],
    );
    await tester.pumpWidget(MaterialApp(home: NotificationsScreen(repository: repo)));
    await tester.pumpAndSettle();

    expect(find.text('New Reply'), findsOneWidget);
    expect(find.text('Emerie replied to your post'), findsOneWidget);
  });
}
