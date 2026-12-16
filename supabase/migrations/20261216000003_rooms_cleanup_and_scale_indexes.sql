-- Remove the 4 auto-seeded dummy demonstration rooms while preserving the first test room
-- ("Naija Connect" / room-naija-connect) and all genuine user-created rooms.
-- Also enforce unique room membership and add scale-ready indexes for large rooms.

DELETE FROM public."messages"
WHERE "conversationId" IN (
  SELECT "_id" FROM public."conversations"
  WHERE "groupChatId" IN (
    SELECT "_id" FROM public."groupChats"
    WHERE "username" IN (
      'room-meet-connect',
      'room-general-chat',
      'room-ideas-trending',
      'room-entertainment-zone'
    )
  )
);

DELETE FROM public."conversations"
WHERE "groupChatId" IN (
  SELECT "_id" FROM public."groupChats"
  WHERE "username" IN (
    'room-meet-connect',
    'room-general-chat',
    'room-ideas-trending',
    'room-entertainment-zone'
  )
);

DELETE FROM public."groupMembers"
WHERE "groupId" IN (
  SELECT "_id" FROM public."groupChats"
  WHERE "username" IN (
    'room-meet-connect',
    'room-general-chat',
    'room-ideas-trending',
    'room-entertainment-zone'
  )
);

DELETE FROM public."eggActivitySessions"
WHERE "roomId" IN (
  SELECT "_id" FROM public."groupChats"
  WHERE "username" IN (
    'room-meet-connect',
    'room-general-chat',
    'room-ideas-trending',
    'room-entertainment-zone'
  )
);

DELETE FROM public."groupPresence"
WHERE "groupId" IN (
  SELECT "_id" FROM public."groupChats"
  WHERE "username" IN (
    'room-meet-connect',
    'room-general-chat',
    'room-ideas-trending',
    'room-entertainment-zone'
  )
);

DELETE FROM public."groupChats"
WHERE "username" IN (
  'room-meet-connect',
  'room-general-chat',
  'room-ideas-trending',
  'room-entertainment-zone'
);

-- Deduplicate any existing groupMembers rows before adding the unique constraint
DELETE FROM public."groupMembers" a
USING public."groupMembers" b
WHERE a."_id" > b."_id"
  AND a."groupId" = b."groupId"
  AND a."userId" = b."userId";

CREATE UNIQUE INDEX IF NOT EXISTS "idx_group_members_unique_group_user"
  ON public."groupMembers" ("groupId", "userId");

CREATE INDEX IF NOT EXISTS "idx_group_members_user_id"
  ON public."groupMembers" ("userId");

CREATE INDEX IF NOT EXISTS "idx_group_members_group_id"
  ON public."groupMembers" ("groupId");
