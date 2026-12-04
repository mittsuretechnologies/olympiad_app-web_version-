import { prisma } from '@/lib/prisma';
import { sendPushToUsers } from '@/lib/push';

// Every in-app notification below also goes to the user's phone as a push.
// Not awaited: a slow or failing Firebase call must never hold up (or break)
// the like / approval / follow that triggered it. `type` and `videoId` tell
// the app which screen to open when the push is tapped.
function push(userIds: string[], title: string, body: string, type: string, videoId?: string | null, link?: string | null) {
  void sendPushToUsers(userIds, { title, body, data: { type, ...(videoId ? { videoId } : {}), ...(link ? { link } : {}) } });
}

interface CreateNotificationInput {
  userId: string;
  type: string;
  title: string;
  message: string;
  videoId?: string | null;
  // What tapping it opens in the app (app://Upload…).
  link?: string | null;
}

// Fire-and-forget-safe: awaited by callers, but a notification failure never
// throws past this function so it can't take down the action that triggered it.
export async function createNotification(entry: CreateNotificationInput) {
  try {
    await prisma.notification.create({
      data: {
        userId:  entry.userId,
        type:    entry.type,
        title:   entry.title,
        message: entry.message,
        videoId: entry.videoId ?? null,
        link:    entry.link ?? null,
      },
    });
    push([entry.userId], entry.title, entry.message, entry.type, entry.videoId, entry.link);
  } catch (error) {
    console.error('Failed to create notification:', error, entry);
  }
}

// Follow alerts are deduped per (recipient, actor) rather than inserting a row
// per event: unfollow/re-follow cycles would otherwise stack up identical
// entries in the recipient's feed. recentActorIds carries the actor, matching
// how VIDEO_LIKED below reuses the same row.
async function upsertActorNotification({
  userId, actorId, type, title, message,
}: { userId: string; actorId: string; type: string; title: string; message: string }) {
  try {
    const existing = await prisma.notification.findFirst({
      where: { userId, type, actorId },
      orderBy: { createdAt: 'desc' },
    });

    if (existing) {
      await prisma.notification.update({
        where: { id: existing.id },
        data: { title, message, isRead: false, createdAt: new Date() },
      });
    } else {
      await prisma.notification.create({
        data: { userId, type, title, message, actorId, count: 1, recentActorIds: [actorId] },
      });
    }
    push([userId], title, message, type);
  } catch (error) {
    console.error(`Failed to record ${type} notification:`, error);
  }
}

// Someone followed a public account.
export async function notifyNewFollower({
  followedId, followerId, followerUserId,
}: { followedId: string; followerId: string; followerUserId: string }) {
  await upsertActorNotification({
    userId:  followedId,
    actorId: followerId,
    type:    'FOLLOW',
    title:   'New Follower',
    message: `${followerUserId} started following you`,
  });
}

// Someone asked to follow a private account.
export async function notifyFollowRequest({
  receiverId, senderId, senderUserId,
}: { receiverId: string; senderId: string; senderUserId: string }) {
  await upsertActorNotification({
    userId:  receiverId,
    actorId: senderId,
    type:    'FOLLOW_REQUEST',
    title:   'Follow Request',
    message: `${senderUserId} requested to follow you`,
  });
}

// A private account approved a pending request — tell the person who asked.
export async function notifyFollowAccepted({
  senderId, receiverId, receiverUserId,
}: { senderId: string; receiverId: string; receiverUserId: string }) {
  await upsertActorNotification({
    userId:  senderId,
    actorId: receiverId,
    type:    'FOLLOW',
    title:   'Follow Request Accepted',
    message: `${receiverUserId} accepted your follow request`,
  });
}

// A video went live — tell everyone who follows its uploader. Called at
// approval time (not upload time): a freshly uploaded video is PENDING and
// invisible to followers until a moderator approves it, so notifying earlier
// would link them to something they can't open. One row per follower, one per
// video — the caller guards against re-notifying on a repeat approval.
export async function notifyFollowersOfNewVideo({
  uploaderId, videoId, uploaderUserId,
}: { uploaderId: string; videoId: string; uploaderUserId: string }) {
  try {
    const follows = await prisma.follow.findMany({
      where:  { followingId: uploaderId },
      select: { followerId: true },
    });
    if (follows.length === 0) return;

    await prisma.notification.createMany({
      data: follows.map(f => ({
        userId:  f.followerId,
        type:    'NEW_VIDEO',
        title:   'New Video',
        message: `${uploaderUserId} uploaded a new video`,
        videoId,
        actorId: uploaderId,
        count: 1,
        recentActorIds: [uploaderId],
      })),
    });
    push(follows.map(f => f.followerId), 'New Video', `${uploaderUserId} uploaded a new video`, 'NEW_VIDEO', videoId);
  } catch (error) {
    console.error('Failed to notify followers of new video:', error);
  }
}

// At most one "New Star" push per video in this window.
const LIKE_PUSH_GAP_MS = 10 * 60 * 1000;

function formatLikeMessage(firstActorUserId: string, count: number): string {
  if (count <= 1) return `${firstActorUserId} starred your video`;
  if (count === 2) return `${firstActorUserId} and 1 other starred your video`;
  return `${firstActorUserId} and ${count - 1} others starred your video`;
}

// Aggregates stars/likes on the same video into a single, ever-growing
// notification instead of inserting one row per like — otherwise a video that
// goes viral would flood the owner's notification feed (and the table) with
// thousands of rows, and two different people starring the same video would
// wrongly show up as two separate alerts. There is at most one VIDEO_LIKED
// row per (owner, video), regardless of read state: every new like updates
// that same row (bumping its count and resurfacing it as unread) rather than
// starting a new group, matching how Instagram keeps one growing notification
// per post.
export async function notifyVideoLiked({
  ownerId, videoId, likerUserId,
}: { ownerId: string; videoId: string; likerUserId: string }) {
  try {
    const existing = await prisma.notification.findFirst({
      where: { userId: ownerId, videoId, type: 'VIDEO_LIKED' },
      orderBy: { createdAt: 'desc' },
    });

    if (existing) {
      const nextCount = existing.count + 1;
      const recentActorIds = [likerUserId, ...existing.recentActorIds.filter(id => id !== likerUserId)].slice(0, 3);
      // A video getting lots of stars shouldn't buzz the owner's phone for
      // each one: push only if the last star on it was a while ago.
      const quietLongEnough = Date.now() - existing.createdAt.getTime() > LIKE_PUSH_GAP_MS;
      const message = formatLikeMessage(recentActorIds[0], nextCount);
      await prisma.notification.update({
        where: { id: existing.id },
        data: {
          count: nextCount,
          recentActorIds,
          message,
          isRead: false,
          createdAt: new Date(), // resurface to the top of the feed
        },
      });
      if (quietLongEnough) push([ownerId], 'New Star', message, 'VIDEO_LIKED', videoId);
    } else {
      await prisma.notification.create({
        data: {
          userId:  ownerId,
          type:    'VIDEO_LIKED',
          title:   'New Star',
          message: formatLikeMessage(likerUserId, 1),
          videoId,
          count: 1,
          recentActorIds: [likerUserId],
        },
      });
      push([ownerId], 'New Star', formatLikeMessage(likerUserId, 1), 'VIDEO_LIKED', videoId);
    }
  } catch (error) {
    console.error('Failed to record like notification:', error);
  }
}
