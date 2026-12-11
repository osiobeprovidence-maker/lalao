import 'package:flutter_test/flutter_test.dart';
import 'package:lalao_mobile/services/lalao_repository.dart';

void main() {
  test('LivePost.fromJson parses normal posts and topic posts accurately', () {
    final post = LivePost.fromJson({
      'id': 'post_123',
      'text': 'Why do local communities thrive?\n\nBecause trust matters.',
      'contentTopics': ['tech', 'community'],
      'likesCount': 12,
      'commentsCount': 4,
      'isLiked': true,
      'createdAt': '2h ago',
      'author': {
        'id': 'usr_1',
        'name': 'Providence Osiobe',
        'username': 'riderezzygmailcom',
        'avatar': 'https://res.cloudinary.com/example/avatar.jpg',
        'isFollowing': true,
        'verificationStatus': 'verified',
      },
    });

    expect(post.id, 'post_123');
    expect(post.isTopicPost, isTrue);
    expect(post.contentTopics, ['tech', 'community']);
    expect(post.likesCount, 12);
    expect(post.isLiked, isTrue);
    expect(post.author.name, 'Providence Osiobe');
    expect(post.author.isVerified, isTrue);
  });

  test('LiveSearchResult.fromJson parses universal search sections without pages/shop', () {
    final res = LiveSearchResult.fromJson({
      'people': [
        {'id': 'u1', 'name': 'Emerie', 'username': 'emerie', 'avatar': ''},
      ],
      'content': [
        {
          'id': 'p1',
          'text': 'Breaking Bad discussion',
          'createdAt': '1d ago',
          'author': {'id': 'u1', 'name': 'Emerie', 'username': 'emerie', 'avatar': ''},
        },
      ],
      'videos': [],
      'topics': [
        {'id': 't1', 'slug': 'gaming', 'displayName': 'Gaming'},
      ],
      'communities': [],
      'events': [],
      'locations': [
        {'name': 'Lagos, Nigeria', 'count': 5},
      ],
      'isEmpty': false,
    });

    expect(res.isEmpty, isFalse);
    expect(res.people.length, 1);
    expect(res.content.length, 1);
    expect(res.topics.length, 1);
    expect(res.locations.length, 1);
  });

  test('LiveWallet.fromJson parses balance and PIN status', () {
    final wallet = LiveWallet.fromJson({'balance': 2500, 'hasPin': true});
    expect(wallet.balanceCredits, 2500.0);
    expect(wallet.hasPin, isTrue);
  });
}
