import { Router } from 'express';
import multer from 'multer';
import crypto from 'crypto';
import { supabase } from '../services/supabase';
import { authenticate } from '../middleware/auth';
import { validate } from '../middleware/validate';
import { AppError } from '../middleware/errorHandler';
import { AuthenticatedRequest } from '../types';
import { addActivity } from '../services/activityStore';
import { createPostSchema, updatePostSchema } from '../middleware/validationSchemas';
import { createNotification, notifyAdmins, notifyPostDeletedByAdmin } from './notifications';
import { logAudit } from '../services/auditLogger';
import {
  fetchAllMentionCandidateProfiles,
  getProfileIdByUserIdMap,
  matchMentionsInText,
  notifyMentionedUsers,
} from '../utils/mentions';
import {
  getPesoEventsAndAnnouncements,
  PESO_FB_PAGE_URL,
  isExpiredOrInvalidFbCdnUrl,
  sanitizePesoImageUrl,
  sanitizePesoImageList,
  PESO_FALLBACK_IMAGES,
} from '../services/pesoFacebookService';

const router = Router();

/**
 * Resolves any custom or string ID (like peso-fb-post-1795603873) into a deterministic, valid RFC4122 UUID.
 * This ensures full compatibility with PostgreSQL UUID columns in feed_posts, feed_post_likes, and feed_post_comments.
 */
export function getDeterministicUuid(input: string): string {
  if (!input) return input;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input)) {
    return input;
  }
  const hash = crypto.createHash('md5').update(`alumni-peso-feed-${input}`).digest('hex');
  return [
    hash.substring(0, 8),
    hash.substring(8, 12),
    '4' + hash.substring(13, 16),
    'a' + hash.substring(17, 20),
    hash.substring(20, 32),
  ].join('-');
}

/**
 * Ensures an announcements-table item or official PESO Facebook item has a shadow row in feed_posts so
 * feed_post_likes, feed_post_comments, and reactions work seamlessly for official posts.
 */
async function ensureFeedPostExists(postId: string): Promise<any | null> {
  const resolvedId = getDeterministicUuid(postId);

  const { data: existingPost } = await supabase
    .from('feed_posts')
    .select('*')
    .eq('id', resolvedId)
    .maybeSingle();

  if (existingPost) {
    const hasExpiredImage = isExpiredOrInvalidFbCdnUrl(existingPost.image_url);
    const hasExpiredGallery =
      Array.isArray(existingPost.event_gallery) &&
      existingPost.event_gallery.some((u: any) => isExpiredOrInvalidFbCdnUrl(u));

    if (hasExpiredImage || hasExpiredGallery) {
      let replacementImage: string | null = null;
      let replacementGallery: string[] = [];

      try {
        const pesoItems = await getPesoEventsAndAnnouncements();
        const matchedPeso = (pesoItems || []).find(
          (p) => p.id === postId || getDeterministicUuid(p.id) === resolvedId
        );
        if (matchedPeso) {
          replacementGallery = sanitizePesoImageList(matchedPeso.gallery_images, [PESO_FALLBACK_IMAGES.default]);
          replacementImage = sanitizePesoImageUrl(matchedPeso.poster_url, replacementGallery[0] || null);
        }
      } catch {
        // Fall through to generic sanitization
      }

      const cleanGallery =
        replacementGallery.length > 0
          ? replacementGallery
          : sanitizePesoImageList(existingPost.event_gallery, []);
      const cleanImage =
        replacementImage !== null
          ? replacementImage
          : sanitizePesoImageUrl(existingPost.image_url, cleanGallery[0] || null);

      existingPost.image_url = cleanImage;
      existingPost.event_gallery = cleanGallery;

      // Self-heal the stale shadow row in Supabase in the background
      void supabase
        .from('feed_posts')
        .update({ image_url: cleanImage, event_gallery: cleanGallery })
        .eq('id', existingPost.id)
        .then(() => { }, () => { });
    }

    return existingPost;
  }

  const { data: ann } = await supabase
    .from('announcements')
    .select('*')
    .eq('id', resolvedId)
    .eq('status', 'published')
    .maybeSingle();

  if (ann) {
    const shadowPayload = {
      id: ann.id,
      type: 'announcement',
      title: ann.title,
      content: ann.content,
      author: 'CTU-Naga Alumni Office',
      author_avatar: 'C',
      image_url: ann.image_url || null,
      company: null,
      job_url: null,
      tag: ann.is_pinned ? 'Pinned Announcement' : 'Announcement',
      tag_color: ann.is_pinned ? 'bg-orange-50 text-orange-700' : 'bg-blue-50 text-blue-700',
      is_official: true,
      user_id: null,
      like_count: 0,
      comment_count: 0,
      share_count: 0,
      audience: 'public',
      media_type: 'photo',
      comments_disabled: false,
      reactions_summary: {},
      linked_survey_id: ann.linked_survey_id || null,
      created_at: ann.published_at || ann.created_at,
      updated_at: ann.updated_at || ann.created_at,
    };

    const { data: inserted } = await supabase
      .from('feed_posts')
      .upsert(shadowPayload, { onConflict: 'id', ignoreDuplicates: true })
      .select('*')
      .maybeSingle();

    if (inserted) return inserted;

    const { data: refetched } = await supabase
      .from('feed_posts')
      .select('*')
      .eq('id', resolvedId)
      .maybeSingle();

    return refetched || shadowPayload;
  }

  // Support PESO Facebook events and announcements by creating a shadow post
  try {
    const pesoItems = await getPesoEventsAndAnnouncements();
    const matchedPeso = (pesoItems || []).find(
      (p) => p.id === postId || getDeterministicUuid(p.id) === resolvedId
    );

    if (matchedPeso) {
      const isEvent = /event|job fair|venue|gymnasium|sched/i.test(`${matchedPeso.position} ${matchedPeso.job_type}`);
      const venueMatch = matchedPeso.description.match(/(?:Venue\s*:|📍\s*(?:Venue\s*:)?)\s*([^\n\r]+)/i);
      const timeMatch = matchedPeso.description.match(/(?:Time\s*:|⏰\s*(?:Time\s*:)?)\s*([^\n\r]+)/i);

      const shadowPayload = {
        id: resolvedId,
        type: isEvent ? 'event' : 'announcement',
        title: matchedPeso.position,
        content: matchedPeso.description,
        author: 'PESO - City of Naga, Cebu',
        author_avatar: 'P',
        image_url: matchedPeso.poster_url || (matchedPeso.gallery_images && matchedPeso.gallery_images[0]) || null,
        company: 'PESO - City of Naga, Cebu',
        job_url: matchedPeso.application_url || PESO_FB_PAGE_URL,
        tag: isEvent ? 'Official Event' : 'Official Announcement',
        tag_color: isEvent ? 'bg-orange-50 text-orange-700' : 'bg-blue-50 text-blue-700',
        is_official: true,
        user_id: null,
        like_count: 0,
        comment_count: 0,
        share_count: 0,
        audience: 'public',
        media_type: 'photo',
        comments_disabled: false,
        reactions_summary: {},
        linked_survey_id: null,
        event_date: isEvent ? '2026-11-27' : null,
        event_time: timeMatch ? timeMatch[1].trim() : (isEvent ? '9:00 AM - 4:00 PM' : null),
        event_location: venueMatch ? venueMatch[1].trim() : (isEvent ? 'Brgy. Colon Gymnasium, City of Naga, Cebu' : null),
        event_gallery: matchedPeso.gallery_images || [],
        created_at: matchedPeso.created_at,
        updated_at: matchedPeso.created_at,
      };

      const { data: inserted } = await supabase
        .from('feed_posts')
        .upsert(shadowPayload, { onConflict: 'id', ignoreDuplicates: true })
        .select('*')
        .maybeSingle();

      if (inserted) return inserted;

      const { data: refetched } = await supabase
        .from('feed_posts')
        .select('*')
        .eq('id', resolvedId)
        .maybeSingle();

      return refetched || shadowPayload;
    }
  } catch {
    // Fall through if PESO lookup fails
  }

  return null;
}

function summarizeLikes(likes: Array<{ reaction_type?: string | null }>) {
  const summary: Record<string, number> = {};
  (likes || []).forEach((l) => {
    const r = l.reaction_type || '👍';
    summary[r] = (summary[r] || 0) + 1;
  });
  const totalCount = (likes || []).length;
  const topReactions = Object.entries(summary)
    .filter(([_, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([emoji]) => emoji);
  return {
    like_count: totalCount,
    reactions_summary: summary,
    top_reactions: topReactions.length > 0 ? topReactions : (totalCount > 0 ? ['👍'] : []),
  };
}

const uploadMedia = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB
  fileFilter: (_req, file, cb) => {
    const isImage = file.mimetype.startsWith('image/');
    const isVideo = file.mimetype.startsWith('video/');
    if (isImage || isVideo) {
      cb(null, true);
    } else {
      cb(new AppError('Only image and video files are permitted for feed posts.', 400));
    }
  },
});

// GET /api/feed - list all feed posts with audience filter and reaction status
router.get('/', authenticate, async (req: AuthenticatedRequest, res, next) => {
  try {
    const { sort } = req.query;
    let orderColumn = 'created_at';
    let ascending = false;

    if (sort === 'top' || sort === 'hot' || sort === 'best') {
      orderColumn = 'like_count';
      ascending = false;
    }

    const { data: posts, error } = await supabase
      .from('feed_posts')
      .select('*')
      .order(orderColumn, { ascending });

    if (error) throw new AppError(error.message, 500);

    // Get current user profile ID and accepted connections to filter 'friends' posts
    const { data: myProfile } = await supabase
      .from('profiles')
      .select('id')
      .eq('user_id', req.user!.userId)
      .maybeSingle();

    const friendUserIds = new Set<string>();
    if (myProfile?.id) {
      const { data: myConns } = await supabase
        .from('connections')
        .select('requester_id, recipient_id, requester:profiles!connections_requester_id_fkey(user_id), recipient:profiles!connections_recipient_id_fkey(user_id)')
        .eq('status', 'accepted')
        .or(`requester_id.eq.${myProfile.id},recipient_id.eq.${myProfile.id}`);

      (myConns || []).forEach((c: any) => {
        if (c.requester?.user_id) friendUserIds.add(c.requester.user_id);
        if (c.recipient?.user_id) friendUserIds.add(c.recipient.user_id);
      });
    }

    // Merge published announcements
    const { data: announcements, error: annError } = await supabase
      .from('announcements')
      .select('*')
      .eq('status', 'published')
      .order('published_at', { ascending: false });

    if (annError) throw new AppError(annError.message, 500);

    const announcementPosts = (announcements || []).map((a: any) => ({
      id: a.id,
      type: 'announcement',
      title: a.title,
      content: a.content,
      author: 'CTU-Naga Alumni Office',
      author_avatar: 'C',
      image_url: sanitizePesoImageUrl(a.image_url, null),
      company: null,
      job_url: null,
      tag: a.is_pinned ? 'Pinned Announcement' : 'Announcement',
      tag_color: a.is_pinned ? 'bg-orange-50 text-orange-700' : 'bg-blue-50 text-blue-700',
      is_official: true,
      like_count: 0,
      comment_count: 0,
      share_count: 0,
      created_at: a.published_at || a.created_at,
      updated_at: a.updated_at || a.created_at,
      linked_survey_id: a.linked_survey_id,
      audience: 'public',
      feeling: null,
      location: null,
      tagged_friends: [],
      media_type: 'photo',
      video_url: null,
      comments_disabled: false,
      reactions_summary: {},
    }));

    const publishedAnnouncementIds = new Set((announcements || []).map((a: any) => a.id));

    // Filter posts by audience (and hide official announcement shadow rows if unpublished/deleted)
    const visiblePosts = (posts || []).filter((p: any) => {
      if (p.is_official || p.type === 'announcement') {
        return p.type === 'announcement' && p.is_official ? publishedAnnouncementIds.has(p.id) : true;
      }
      const aud = p.audience || 'public';
      if (aud === 'public') return true;
      if (p.user_id === req.user!.userId || req.user!.role === 'admin') return true;
      if (aud === 'friends') {
        return p.user_id && friendUserIds.has(p.user_id);
      }
      if (aud === 'only_me') {
        return false;
      }
      return true;
    });

    // Merge official PESO Facebook Events & Announcements so they appear on the alumni home dashboard
    let pesoFeedPosts: any[] = [];
    try {
      const pesoItems = await getPesoEventsAndAnnouncements();
      pesoFeedPosts = (pesoItems || []).map((p) => {
        const isEvent = /event|job fair|venue|gymnasium|sched/i.test(`${p.position} ${p.job_type}`);
        const venueMatch = p.description.match(/(?:Venue\s*:|📍\s*(?:Venue\s*:)?)\s*([^\n\r]+)/i);
        const dateMatch = p.description.match(/(?:Date\s*:|🗓\s*(?:Date\s*:)?)\s*([^\n\r]+)/i);
        const timeMatch = p.description.match(/(?:Time\s*:|⏰\s*(?:Time\s*:)?)\s*([^\n\r]+)/i);
        const resolvedId = getDeterministicUuid(p.id);

        return {
          id: resolvedId,
          original_peso_id: p.id,
          type: isEvent ? 'event' : 'announcement',
          title: p.position,
          content: p.description,
          author: 'PESO - City of Naga, Cebu',
          author_avatar: 'P',
          image_url: p.poster_url || (p.gallery_images && p.gallery_images[0]) || null,
          company: 'PESO - City of Naga, Cebu',
          job_url: p.application_url || PESO_FB_PAGE_URL,
          tag: isEvent ? 'Official Event' : 'Official Announcement',
          tag_color: isEvent ? 'bg-orange-50 text-orange-700' : 'bg-blue-50 text-blue-700',
          is_official: true,
          like_count: 0,
          comment_count: 0,
          share_count: 0,
          created_at: p.created_at,
          updated_at: p.created_at,
          linked_survey_id: null,
          audience: 'public',
          feeling: null,
          location: venueMatch ? venueMatch[1].trim() : p.location || 'City of Naga, Cebu',
          event_date: dateMatch ? dateMatch[1].trim() : (isEvent ? 'November 27, 2026' : null),
          event_time: timeMatch ? timeMatch[1].trim() : (isEvent ? '9:00 AM - 4:00 PM' : null),
          event_location: venueMatch ? venueMatch[1].trim() : (isEvent ? 'Brgy. Colon Gymnasium, City of Naga, Cebu' : null),
          event_gallery: p.gallery_images || [],
          gallery_images: p.gallery_images || (p.poster_url ? [p.poster_url] : []),
          images: p.gallery_images || (p.poster_url ? [p.poster_url] : []),
          tagged_friends: [],
          media_type: 'photo',
          video_url: null,
          comments_disabled: false,
          reactions_summary: {},
        };
      });

      // Synchronize comment counts and share counts from shadow posts in database
      const pesoUuids = pesoFeedPosts.map((p) => p.id);
      if (pesoUuids.length > 0) {
        const { data: existingShadows } = await supabase
          .from('feed_posts')
          .select('id, comment_count, share_count')
          .in('id', pesoUuids);

        if (existingShadows && existingShadows.length > 0) {
          const shadowMap = new Map(existingShadows.map((s: any) => [s.id, s]));
          pesoFeedPosts.forEach((p) => {
            const shadow = shadowMap.get(p.id);
            if (shadow) {
              p.comment_count = shadow.comment_count || 0;
              p.share_count = shadow.share_count || 0;
            }
          });
        }
      }
    } catch {
      // Fallback gracefully if Facebook fetch errors
    }

    const pesoById = new Map<string, any>(pesoFeedPosts.map((p) => [p.id, p]));

    // Ensure any persisted PESO shadow rows in `feed_posts` use fresh non-expired imagery
    // and sanitize any expired Facebook CDN URLs across all feed items.
    const refreshedVisiblePosts = visiblePosts.map((p: any) => {
      const freshPeso = pesoById.get(p.id);
      if (freshPeso) {
        const hasExpired =
          isExpiredOrInvalidFbCdnUrl(p.image_url) ||
          (Array.isArray(p.event_gallery) && p.event_gallery.some((u: any) => isExpiredOrInvalidFbCdnUrl(u)));
        if (hasExpired) {
          void supabase
            .from('feed_posts')
            .update({ image_url: freshPeso.image_url, event_gallery: freshPeso.event_gallery })
            .eq('id', p.id)
            .then(() => { }, () => { });
        }
        return {
          ...p,
          image_url: freshPeso.image_url,
          event_gallery: freshPeso.event_gallery,
          gallery_images: freshPeso.gallery_images,
          images: freshPeso.images,
        };
      }
      const cleanGallery = sanitizePesoImageList(p.event_gallery, []);
      const cleanImage = sanitizePesoImageUrl(p.image_url, cleanGallery[0] || null);
      if (cleanImage !== p.image_url || (Array.isArray(p.event_gallery) && cleanGallery.length !== p.event_gallery.length)) {
        return {
          ...p,
          image_url: cleanImage,
          event_gallery: cleanGallery,
        };
      }
      return p;
    });

    const seen = new Set<string>();
    const merged = [...refreshedVisiblePosts, ...announcementPosts, ...pesoFeedPosts].filter((p: any) => {
      if (seen.has(p.id)) return false;
      seen.add(p.id);
      return true;
    });

    if (orderColumn === 'like_count') {
      merged.sort((a: any, b: any) => (b.like_count || 0) - (a.like_count || 0));
    } else {
      merged.sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    }

    // Compute authoritative live reaction counts, summaries, and current user's reactions directly from feed_post_likes
    const mergedIds = merged.map((p: any) => p.id).filter(Boolean);
    const likesByPostMap = new Map<string, Array<{ user_id: string; reaction_type: string | null }>>();
    const userReactionMap = new Map<string, string>();
    if (mergedIds.length > 0) {
      const { data: allFeedLikes } = await supabase
        .from('feed_post_likes')
        .select('post_id, user_id, reaction_type')
        .in('post_id', mergedIds);

      (allFeedLikes || []).forEach((l: any) => {
        if (!likesByPostMap.has(l.post_id)) likesByPostMap.set(l.post_id, []);
        likesByPostMap.get(l.post_id)!.push(l);
        if (l.user_id === req.user!.userId) {
          userReactionMap.set(l.post_id, l.reaction_type || '👍');
        }
      });
    }

    const authorProfileMap = await getProfileIdByUserIdMap(merged.map((p: any) => p.user_id).filter(Boolean));
    const hasAnyMention = merged.some((p: any) => typeof p.content === 'string' && p.content.includes('@'));
    const mentionCandidates = hasAnyMention ? await fetchAllMentionCandidateProfiles() : [];

    const result = await Promise.all(merged.map(async (p: any) => {
      let linkedSurvey = null;
      if (p.linked_survey_id) {
        const { data: survey } = await supabase
          .from('surveys')
          .select('id, title, status')
          .eq('id', p.linked_survey_id)
          .single();
        if (survey) linkedSurvey = survey;
      }

      const myReaction = userReactionMap.get(p.id) || null;
      const postLikesList = likesByPostMap.get(p.id);
      const liveStats = postLikesList
        ? summarizeLikes(postLikesList)
        : {
          like_count: 0,
          reactions_summary: {},
          top_reactions: [],
        };

      const mentionedProfiles = hasAnyMention && typeof p.content === 'string' && p.content.includes('@')
        ? matchMentionsInText(p.content, mentionCandidates).map(({ id, name }) => ({ id, name }))
        : [];

      return {
        ...p,
        like_count: liveStats.like_count,
        author_profile_id: p.is_official || !p.user_id ? null : (authorProfileMap.get(p.user_id) || null),
        mentioned_profiles: mentionedProfiles,
        audience: p.audience || 'public',
        feeling: p.feeling || null,
        location: p.location || null,
        tagged_friends: p.tagged_friends || [],
        media_type: p.media_type || 'photo',
        video_url: p.video_url || null,
        comments_disabled: !!p.comments_disabled,
        liked: !!myReaction,
        user_reaction: myReaction,
        reactions_summary: liveStats.reactions_summary,
        top_reactions: liveStats.top_reactions,
        gallery_images: p.gallery_images || p.event_gallery || (p.image_url ? [p.image_url] : []),
        event_gallery: p.event_gallery || p.gallery_images || [],
        images: p.images || p.gallery_images || p.event_gallery || (p.image_url ? [p.image_url] : []),
        linked_survey: linkedSurvey,
      };
    }));

    res.json(result);
  } catch (err) { next(err); }
});

function formatForumCommentsTree(rawComments: any[], viewerProfileId?: string | null) {
  const flat = (Array.isArray(rawComments) ? rawComments : []).map((c: any) => {
    const reactions: Record<string, string[]> =
      c.reactions && typeof c.reactions === 'object' ? c.reactions : {};
    let userReaction: string | null = null;
    let totalLikes = 0;
    const reactionsSummary: Record<string, number> = {};

    Object.entries(reactions).forEach(([emoji, ids]) => {
      const list = Array.isArray(ids) ? ids : [];
      if (list.length > 0) {
        reactionsSummary[emoji] = list.length;
        totalLikes += list.length;
        if (viewerProfileId && list.includes(viewerProfileId)) {
          userReaction = emoji;
        }
      }
    });

    const topReactions = Object.entries(reactionsSummary)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([emoji]) => emoji);

    return {
      id: c.id,
      author: c.author_name || 'CTU-Naga Alumnus',
      author_avatar: c.author_avatar || null,
      author_profile_id: c.author_id || null,
      content: c.content || '',
      created_at: c.created_at || new Date().toISOString(),
      parent_id: c.parent_id || null,
      like_count: totalLikes,
      liked: Boolean(userReaction),
      user_reaction: userReaction,
      reactions_summary: reactionsSummary,
      top_reactions: topReactions,
      replies: [] as any[],
    };
  });

  const roots: any[] = [];
  const replyMap = new Map<string, any[]>();
  flat.forEach((c) => {
    if (c.parent_id) {
      if (!replyMap.has(c.parent_id)) replyMap.set(c.parent_id, []);
      replyMap.get(c.parent_id)!.push(c);
    } else {
      roots.push(c);
    }
  });
  return roots.map((c) => ({ ...c, replies: replyMap.get(c.id) || [] }));
}

async function getUserProfilePosts(
  targetUserId: string,
  viewerUserId: string,
  viewerRole: string
): Promise<any[]> {
  const isMe = targetUserId === viewerUserId;

  const [{ data: targetProfile }, { data: viewerProfile }] = await Promise.all([
    supabase
      .from('profiles')
      .select('id, user_id, first_name, last_name, avatar_url')
      .eq('user_id', targetUserId)
      .maybeSingle(),
    supabase
      .from('profiles')
      .select('id')
      .eq('user_id', viewerUserId)
      .maybeSingle(),
  ]);

  let feedQuery = supabase
    .from('feed_posts')
    .select('*')
    .eq('user_id', targetUserId)
    .order('created_at', { ascending: false });

  if (!isMe && viewerRole !== 'admin') {
    let isFriend = false;
    if (viewerProfile && targetProfile) {
      const { data: conn } = await supabase
        .from('connections')
        .select('id')
        .eq('status', 'accepted')
        .or(`and(requester_id.eq.${viewerProfile.id},recipient_id.eq.${targetProfile.id}),and(requester_id.eq.${targetProfile.id},recipient_id.eq.${viewerProfile.id})`)
        .maybeSingle();
      if (conn) isFriend = true;
    }

    if (isFriend) {
      feedQuery = feedQuery.in('audience', ['public', 'friends']);
    } else {
      feedQuery = feedQuery.eq('audience', 'public');
    }
  }

  const forumPromise = targetProfile?.id
    ? supabase
      .from('forum_posts')
      .select('*, group:community_groups(id, name, category)')
      .eq('author_id', targetProfile.id)
      .order('created_at', { ascending: false })
    : Promise.resolve({ data: [] as any[], error: null });

  const [{ data: feedPosts, error }, { data: forumPosts }, { data: userLikes }] = await Promise.all([
    feedQuery,
    forumPromise,
    supabase.from('feed_post_likes').select('post_id, reaction_type').eq('user_id', viewerUserId),
  ]);

  if (error) throw new AppError(error.message, 500);

  const userReactionMap = new Map<string, string>();
  (userLikes || []).forEach((l: any) => {
    userReactionMap.set(l.post_id, l.reaction_type || '👍');
  });

  const allPostsForMentions = [...(feedPosts || []), ...(forumPosts || [])];
  const hasAnyMention = allPostsForMentions.some(
    (p: any) => typeof p.content === 'string' && p.content.includes('@')
  );
  const mentionCandidates = hasAnyMention ? await fetchAllMentionCandidateProfiles() : [];

  const authorProfileId = targetProfile?.id || null;
  const authorName =
    targetProfile
      ? `${targetProfile.first_name || ''} ${targetProfile.last_name || ''}`.trim() || 'CTU-Naga Alumnus'
      : 'CTU-Naga Alumnus';

  const formattedFeed = (feedPosts || []).map((p: any) => {
    const myReaction = userReactionMap.get(p.id) || null;
    const reactionsSummary = p.reactions_summary || (p.like_count > 0 ? { '👍': p.like_count } : {});
    const topReactions = Object.entries(reactionsSummary)
      .filter(([, count]: any) => count > 0)
      .sort((a: any, b: any) => b[1] - a[1])
      .slice(0, 3)
      .map(([emoji]) => emoji);

    const mentionedProfiles =
      hasAnyMention && typeof p.content === 'string' && p.content.includes('@')
        ? matchMentionsInText(p.content, mentionCandidates).map(({ id, name }) => ({ id, name }))
        : [];

    return {
      ...p,
      author_profile_id: p.is_official || !p.user_id ? null : authorProfileId,
      mentioned_profiles: mentionedProfiles,
      audience: p.audience || 'public',
      feeling: p.feeling || null,
      location: p.location || null,
      tagged_friends: p.tagged_friends || [],
      media_type: p.media_type || 'photo',
      video_url: p.video_url || null,
      comments_disabled: !!p.comments_disabled,
      liked: !!myReaction,
      user_reaction: myReaction,
      reactions_summary: reactionsSummary,
      top_reactions: topReactions.length > 0 ? topReactions : (p.like_count > 0 ? ['👍'] : []),
    };
  });

  const formattedForum = (forumPosts || []).map((fp: any) => {
    const groupObj = Array.isArray(fp.group) ? fp.group[0] : fp.group;
    const groupName = groupObj?.name || 'Alumni Forum';
    const likedBy: string[] = Array.isArray(fp.liked_by) ? fp.liked_by : [];
    const viewerLiked = Boolean(viewerProfile?.id && likedBy.includes(viewerProfile.id));
    const totalLikes = typeof fp.like_count === 'number' ? fp.like_count : likedBy.length;
    const rawComments: any[] = Array.isArray(fp.comments) ? fp.comments : [];
    const mentionedProfiles =
      hasAnyMention && typeof fp.content === 'string' && fp.content.includes('@')
        ? matchMentionsInText(fp.content, mentionCandidates).map(({ id, name }) => ({ id, name }))
        : [];

    return {
      id: fp.id,
      user_id: targetUserId,
      type: 'forum',
      is_forum_post: true,
      forum_group_id: fp.group_id || null,
      forum_group_name: groupName,
      forum_tags: Array.isArray(fp.tags) ? fp.tags : [],
      title: fp.title || null,
      content: fp.content || '',
      author: authorName,
      author_avatar: targetProfile?.avatar_url || null,
      author_profile_id: authorProfileId,
      tag: `Forum · ${groupName}`,
      tag_color: 'bg-indigo-50 text-indigo-700',
      created_at: fp.created_at,
      updated_at: fp.updated_at || fp.created_at,
      like_count: totalLikes,
      comment_count: rawComments.length,
      share_count: 0,
      audience: 'public',
      media_type: 'photo',
      video_url: null,
      image_url: null,
      comments_disabled: false,
      liked: viewerLiked,
      user_reaction: viewerLiked ? '👍' : null,
      reactions_summary: totalLikes > 0 ? { '👍': totalLikes } : {},
      top_reactions: totalLikes > 0 ? ['👍'] : [],
      mentioned_profiles: mentionedProfiles,
      forum_comments: formatForumCommentsTree(rawComments, viewerProfile?.id),
    };
  });

  return [...formattedFeed, ...formattedForum].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
}

// GET /api/feed/mine - get current user's posts (including Alumni Forum posts)
router.get('/mine', authenticate, async (req: AuthenticatedRequest, res, next) => {
  try {
    const posts = await getUserProfilePosts(req.user!.userId, req.user!.userId, req.user!.role);
    res.json(posts);
  } catch (err) { next(err); }
});

// GET /api/feed/user/:userId - get posts by a specific user (including Alumni Forum posts, with audience checks)
router.get('/user/:userId', authenticate, async (req: AuthenticatedRequest, res, next) => {
  try {
    let targetUserId = req.params.userId;
    if (!targetUserId || targetUserId === 'undefined' || targetUserId === 'null') {
      return res.json([]);
    }

    // Support looking up by profile id or user id
    const { data: profileCheck } = await supabase
      .from('profiles')
      .select('user_id')
      .eq('id', targetUserId)
      .maybeSingle();

    if (profileCheck?.user_id) {
      targetUserId = profileCheck.user_id;
    }

    const posts = await getUserProfilePosts(targetUserId, req.user!.userId, req.user!.role);
    res.json(posts);
  } catch (err) { next(err); }
});

// GET /api/feed/:id - single post with comments and nested replies
router.get('/:id', authenticate, async (req: AuthenticatedRequest, res, next) => {
  try {
    const resolvedId = getDeterministicUuid(req.params.id);
    const post = await ensureFeedPostExists(resolvedId);
    if (!post) throw new AppError('Post not found', 404);

    const cleanPostId = post.id || resolvedId;

    // Fetch live likes for this post
    const { data: allPostLikes } = await supabase
      .from('feed_post_likes')
      .select('id, user_id, reaction_type')
      .eq('post_id', cleanPostId);
    const like = (allPostLikes || []).find((l: any) => l.user_id === req.user!.userId) || null;

    const { data: comments, error: commentsError } = await supabase
      .from('feed_post_comments')
      .select('*')
      .eq('post_id', cleanPostId)
      .order('created_at', { ascending: true });

    if (commentsError) throw new AppError(commentsError.message, 500);

    // Fetch all reactions for these comments to build reactions_summary and top_reactions
    const commentIds = (comments || []).map((c: any) => c.id);
    const commentReactionMap = new Map<string, string>();
    const commentReactionsSummaryMap = new Map<string, Record<string, number>>();
    const commentTopReactionsMap = new Map<string, string[]>();

    if (commentIds.length > 0) {
      const { data: allReactions } = await supabase
        .from('feed_comment_reactions')
        .select('comment_id, reaction_type, user_id')
        .in('comment_id', commentIds);

      (allReactions || []).forEach((r: any) => {
        const emoji = r.reaction_type || '👍';
        if (r.user_id === req.user!.userId) {
          commentReactionMap.set(r.comment_id, emoji);
        }
        if (!commentReactionsSummaryMap.has(r.comment_id)) {
          commentReactionsSummaryMap.set(r.comment_id, {});
        }
        const summ = commentReactionsSummaryMap.get(r.comment_id)!;
        summ[emoji] = (summ[emoji] || 0) + 1;
      });

      commentReactionsSummaryMap.forEach((summ, commentId) => {
        const top = Object.entries(summ)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([emoji]) => emoji);
        commentTopReactionsMap.set(commentId, top);
      });
    }

    // Enrich with author_profile_id, live avatar_url, and mentioned_profiles
    const allUserIds = Array.from(new Set([post.user_id, ...(comments || []).map((c: any) => c.user_id)].filter(Boolean)));
    const [authorProfileMap, { data: avatarProfiles }] = await Promise.all([
      getProfileIdByUserIdMap(allUserIds),
      allUserIds.length > 0
        ? supabase.from('profiles').select('user_id, avatar_url').in('user_id', allUserIds)
        : Promise.resolve({ data: [] as any[] }),
    ]);
    const avatarByUserId = new Map<string, string | null>();
    (avatarProfiles || []).forEach((p: any) => {
      if (p?.user_id) avatarByUserId.set(p.user_id, p.avatar_url || null);
    });
    const isImageUrl = (val: any) =>
      typeof val === 'string' && (val.startsWith('http') || val.startsWith('/') || val.startsWith('data:image/'));

    const hasAnyMention =
      (typeof post.content === 'string' && post.content.includes('@')) ||
      (comments || []).some((c: any) => typeof c.content === 'string' && c.content.includes('@'));
    const mentionCandidates = hasAnyMention ? await fetchAllMentionCandidateProfiles() : [];

    // Structure comments into parent and replies
    const commentList: any[] = [];
    const replyMap = new Map<string, any[]>();
    (comments || []).forEach((c: any) => {
      const summ = commentReactionsSummaryMap.get(c.id) || {};
      const cMentions = hasAnyMention && typeof c.content === 'string' && c.content.includes('@')
        ? matchMentionsInText(c.content, mentionCandidates).map(({ id, name }) => ({ id, name }))
        : [];
      const liveAvatar = c.user_id ? avatarByUserId.get(c.user_id) : null;
      const resolvedAvatar = isImageUrl(liveAvatar) ? liveAvatar : (isImageUrl(c.author_avatar) ? c.author_avatar : null);
      const enriched = {
        ...c,
        author_avatar: resolvedAvatar,
        author_profile_id: c.user_id ? (authorProfileMap.get(c.user_id) || null) : null,
        mentioned_profiles: cMentions,
        like_count: c.like_count || 0,
        liked: commentReactionMap.has(c.id),
        user_reaction: commentReactionMap.get(c.id) || null,
        reactions_summary: summ,
        top_reactions: commentTopReactionsMap.get(c.id) || (c.like_count > 0 ? ['👍'] : []),
      };
      if (c.parent_id) {
        if (!replyMap.has(c.parent_id)) replyMap.set(c.parent_id, []);
        replyMap.get(c.parent_id)!.push(enriched);
      } else {
        commentList.push(enriched);
      }
    });

    const finalComments = commentList.map((c: any) => ({
      ...c,
      replies: replyMap.get(c.id) || [],
    }));

    const liveStats = summarizeLikes(allPostLikes || []);

    const postMentions = hasAnyMention && typeof post.content === 'string' && post.content.includes('@')
      ? matchMentionsInText(post.content, mentionCandidates).map(({ id, name }) => ({ id, name }))
      : [];

    res.json({
      ...post,
      like_count: liveStats.like_count,
      author_profile_id: post.is_official || !post.user_id ? null : (authorProfileMap.get(post.user_id) || null),
      mentioned_profiles: postMentions,
      audience: post.audience || 'public',
      feeling: post.feeling || null,
      location: post.location || null,
      tagged_friends: post.tagged_friends || [],
      media_type: post.media_type || 'photo',
      video_url: post.video_url || null,
      comments_disabled: !!post.comments_disabled,
      liked: !!like,
      user_reaction: like?.reaction_type || (like ? '👍' : null),
      reactions_summary: liveStats.reactions_summary,
      top_reactions: liveStats.top_reactions,
      gallery_images: post.gallery_images || post.event_gallery || (post.image_url ? [post.image_url] : []),
      event_gallery: post.event_gallery || post.gallery_images || [],
      images: post.images || post.gallery_images || post.event_gallery || (post.image_url ? [post.image_url] : []),
      comments: finalComments,
    });
  } catch (err) { next(err); }
});

// GET /api/feed/:id/reactions - list of users who reacted to a post
router.get('/:id/reactions', authenticate, async (req: AuthenticatedRequest, res, next) => {
  try {
    const resolvedId = getDeterministicUuid(req.params.id);
    const { data: likes, error } = await supabase
      .from('feed_post_likes')
      .select('id, reaction_type, user_id, created_at')
      .eq('post_id', resolvedId);

    if (error) throw new AppError(error.message, 500);

    const userIds = (likes || []).map((l: any) => l.user_id);
    const profileMap = new Map<string, any>();
    if (userIds.length > 0) {
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, user_id, first_name, last_name, avatar_url, headline')
        .in('user_id', userIds);
      (profiles || []).forEach((p: any) => profileMap.set(p.user_id, p));
    }

    const result = (likes || []).map((l: any) => {
      const p = profileMap.get(l.user_id);
      return {
        id: l.id,
        user_id: l.user_id,
        profile_id: p?.id || null,
        reaction_type: l.reaction_type || '👍',
        name: p ? `${p.first_name} ${p.last_name}` : 'Alumnus',
        avatar: p?.avatar_url || null,
        headline: p?.headline || '',
        created_at: l.created_at,
      };
    });

    res.json(result);
  } catch (err) { next(err); }
});

// POST /api/feed/upload - upload photo or video file for feed post
router.post('/upload', authenticate, uploadMedia.single('file'), async (req: AuthenticatedRequest, res, next) => {
  try {
    if (!req.file) throw new AppError('No file uploaded', 400);

    const isVideo = req.file.mimetype.startsWith('video/');
    const mediaType = isVideo ? 'video' : 'photo';
    const originalExt = req.file.originalname.split('.').pop()?.toLowerCase();
    const ext = originalExt ? originalExt.replace(/[^a-z0-9]/gi, '') : (isVideo ? 'mp4' : 'jpg');
    const randomHex = crypto.randomBytes(8).toString('hex');
    const fileName = `${mediaType}s/${req.user!.userId}_${Date.now()}_${randomHex}.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from('feed-media')
      .upload(fileName, req.file.buffer, {
        contentType: req.file.mimetype,
        upsert: true,
      });

    if (uploadError) {
      console.error('[Feed Media Upload] Error:', uploadError);
      throw new AppError(`Media upload failed: ${uploadError.message}`, 500);
    }

    const { data: urlData } = supabase.storage
      .from('feed-media')
      .getPublicUrl(fileName);

    return res.json({
      url: urlData.publicUrl,
      media_type: mediaType,
      file_name: req.file.originalname,
      size: req.file.size,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/feed - create a new post
router.post('/', authenticate, validate(createPostSchema), async (req: AuthenticatedRequest, res, next) => {
  try {
    const {
      content,
      title,
      image_url,
      type = 'post',
      tag,
      audience = 'public',
      feeling,
      location,
      tagged_friends,
      mentions,
      media_type = 'photo',
      video_url,
    } = req.body;
    const userId = req.user!.userId;

    const { data: profile } = await supabase
      .from('profiles')
      .select('id, first_name, last_name, avatar_url')
      .eq('user_id', userId)
      .single();

    const authorName = profile
      ? `${profile.first_name} ${profile.last_name}`
      : req.user!.email.split('@')[0];

    const authorAvatar = profile?.avatar_url || (profile
      ? `${profile.first_name[0]}${profile.last_name[0]}`
      : req.user!.email[0].toUpperCase());

    const { data: post, error } = await supabase
      .from('feed_posts')
      .insert({
        user_id: userId,
        type: type || 'post',
        title: title || '',
        content: content.trim(),
        author: authorName,
        author_avatar: authorAvatar,
        image_url: image_url || null,
        tag: tag || 'Alumni Post',
        tag_color: 'bg-emerald-50 text-emerald-700',
        is_official: req.user!.role === 'admin' || req.user!.role === 'staff',
        like_count: 0,
        comment_count: 0,
        share_count: 0,
        audience: audience || 'public',
        feeling: feeling || null,
        location: location || null,
        tagged_friends: Array.isArray(tagged_friends) ? tagged_friends : [],
        media_type: media_type || 'photo',
        video_url: video_url || null,
        comments_disabled: false,
        reactions_summary: {},
      })
      .select()
      .single();

    if (error) throw new AppError(error.message, 500);

    addActivity(authorName, 'created', 'a new post').catch(() => { });

    const combinedExplicit = [
      ...(Array.isArray(mentions) ? mentions : []),
      ...(Array.isArray(tagged_friends) ? tagged_friends : []),
    ];
    notifyMentionedUsers({
      content: post.content,
      actorUserId: userId,
      actorName: authorName,
      link: '/?post=' + post.id,
      titlePrefix: 'You Were Mentioned in a Post',
      explicitMentions: combinedExplicit,
    }).catch(() => { });

    const mentionCandidates = post.content.includes('@') ? await fetchAllMentionCandidateProfiles() : [];
    const mentionedProfiles = post.content.includes('@')
      ? matchMentionsInText(post.content, mentionCandidates).map(({ id, name }) => ({ id, name }))
      : combinedExplicit.filter((m) => m?.id && m?.name);

    res.status(201).json({
      ...post,
      author_profile_id: profile?.id || null,
      mentioned_profiles: mentionedProfiles,
      liked: false,
      user_reaction: null,
      top_reactions: [],
      reactions_summary: {},
      comments: [],
    });
  } catch (err) { next(err); }
});

// PUT /api/feed/:id - edit post
router.put('/:id', authenticate, validate(updatePostSchema), async (req: AuthenticatedRequest, res, next) => {
  try {
    const postId = req.params.id;
    const { data: post, error: findError } = await supabase
      .from('feed_posts')
      .select('id, user_id')
      .eq('id', postId)
      .single();

    if (findError || !post) throw new AppError('Post not found', 404);

    if (post.user_id !== req.user!.userId && req.user!.role !== 'admin') {
      throw new AppError('Unauthorized: You can only edit your own posts.', 403);
    }

    const { content, title, image_url, audience, feeling, location, tagged_friends, comments_disabled } = req.body;
    const updateData: any = { updated_at: new Date().toISOString() };
    if (content !== undefined) updateData.content = content.trim();
    if (title !== undefined) updateData.title = title;
    if (image_url !== undefined) updateData.image_url = image_url;
    if (audience !== undefined) updateData.audience = audience;
    if (feeling !== undefined) updateData.feeling = feeling;
    if (location !== undefined) updateData.location = location;
    if (tagged_friends !== undefined) updateData.tagged_friends = tagged_friends;
    if (comments_disabled !== undefined) updateData.comments_disabled = comments_disabled;

    const { data: updated, error } = await supabase
      .from('feed_posts')
      .update(updateData)
      .eq('id', postId)
      .select()
      .single();

    if (error) throw new AppError(error.message, 500);
    res.json(updated);
  } catch (err) { next(err); }
});

async function applyPostReaction(postId: string, userId: string, reaction: string) {
  const resolvedId = getDeterministicUuid(postId);
  const targetPost = await ensureFeedPostExists(resolvedId);
  if (!targetPost) {
    throw new AppError('Post not found', 404);
  }
  const cleanPostId = targetPost.id || resolvedId;

  const { data: existing, error: lookupError } = await supabase
    .from('feed_post_likes')
    .select('id, reaction_type')
    .eq('post_id', cleanPostId)
    .eq('user_id', userId)
    .maybeSingle();

  if (lookupError) throw new AppError(lookupError.message, 500);

  let userReaction: string | null = null;
  let liked = false;

  if (existing && existing.reaction_type === reaction) {
    const { error: delErr } = await supabase.from('feed_post_likes').delete().eq('id', existing.id);
    if (delErr) throw new AppError(delErr.message, 500);
    liked = false;
    userReaction = null;
  } else if (existing) {
    const { error: updErr } = await supabase
      .from('feed_post_likes')
      .update({ reaction_type: reaction })
      .eq('id', existing.id);
    if (updErr) throw new AppError(updErr.message, 500);
    liked = true;
    userReaction = reaction;
  } else {
    const { error: insErr } = await supabase
      .from('feed_post_likes')
      .insert({ post_id: cleanPostId, user_id: userId, reaction_type: reaction });
    if (insErr) {
      if (insErr.code === '23505') {
        const { error: fallbackUpdErr } = await supabase
          .from('feed_post_likes')
          .update({ reaction_type: reaction })
          .eq('post_id', cleanPostId)
          .eq('user_id', userId);
        if (fallbackUpdErr) throw new AppError(fallbackUpdErr.message, 500);
      } else {
        throw new AppError(insErr.message, 500);
      }
    }
    liked = true;
    userReaction = reaction;

    const { data: profile } = await supabase
      .from('profiles')
      .select('first_name, last_name')
      .eq('user_id', userId)
      .maybeSingle();
    const displayName = profile ? `${profile.first_name || ''} ${(profile.last_name || '').charAt(0)}.`.trim() : 'An alumnus';
    addActivity(displayName, 'reacted to', 'a post').catch(() => { });
  }

  const { data: allLikes, error: countErr } = await supabase
    .from('feed_post_likes')
    .select('reaction_type')
    .eq('post_id', cleanPostId);

  if (countErr) throw new AppError(countErr.message, 500);

  const liveStats = summarizeLikes(allLikes || []);

  await supabase
    .from('feed_posts')
    .update({ like_count: liveStats.like_count, reactions_summary: liveStats.reactions_summary })
    .eq('id', cleanPostId);

  if (liked && targetPost.user_id && targetPost.user_id !== userId) {
    const { data: senderProfile } = await supabase
      .from('profiles')
      .select('first_name, last_name')
      .eq('user_id', userId)
      .maybeSingle();

    const senderName = senderProfile
      ? `${senderProfile.first_name || ''} ${senderProfile.last_name || ''}`.trim()
      : 'An alumnus';

    createNotification({
      userId: targetPost.user_id,
      type: 'post',
      title: 'New Reaction on Your Post',
      message: `${senderName} reacted ${userReaction || '👍'} to your post.`,
      link: '/?post=' + cleanPostId,
    }).catch(() => { });
  }

  return {
    liked,
    user_reaction: userReaction,
    like_count: liveStats.like_count,
    reactions_summary: liveStats.reactions_summary,
    top_reactions: liveStats.top_reactions,
  };
}

// POST /api/feed/:id/reaction - react to post with real emoji
router.post('/:id/reaction', authenticate, async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await applyPostReaction(req.params.id, req.user!.userId, req.body?.reaction || '👍');
    res.json(result);
  } catch (err) { next(err); }
});

// POST /api/feed/:id/like - backward compatibility alias
router.post('/:id/like', authenticate, async (req: AuthenticatedRequest, res, next) => {
  try {
    const result = await applyPostReaction(req.params.id, req.user!.userId, req.body?.reaction || '👍');
    res.json(result);
  } catch (err) { next(err); }
});

// POST /api/feed/:id/comments - add a comment or reply
router.post('/:id/comments', authenticate, async (req: AuthenticatedRequest, res, next) => {
  try {
    const { content, parent_id, mentions } = req.body;
    if (!content || !content.trim()) throw new AppError('Comment content is required', 400);

    const resolvedId = getDeterministicUuid(req.params.id);
    const post = await ensureFeedPostExists(resolvedId);
    if (!post) throw new AppError('Post not found', 404);

    if (post.comments_disabled) {
      throw new AppError('Comments are turned off for this post.', 400);
    }

    const cleanPostId = post.id || resolvedId;

    const { data: profile } = await supabase
      .from('profiles')
      .select('id, first_name, last_name, avatar_url')
      .eq('user_id', req.user!.userId)
      .single();

    const displayName = profile
      ? `${profile.first_name} ${profile.last_name}`
      : req.user!.email;
    const avatar = profile?.avatar_url || null;

    const { data: comment, error } = await supabase
      .from('feed_post_comments')
      .insert({
        post_id: cleanPostId,
        user_id: req.user!.userId,
        author: displayName,
        author_avatar: avatar,
        content: content.trim(),
        parent_id: parent_id || null,
        like_count: 0,
      })
      .select()
      .single();

    if (error) throw new AppError(error.message, 500);

    // Increment comment count on the post
    const { data: curr } = await supabase
      .from('feed_posts')
      .select('comment_count')
      .eq('id', cleanPostId)
      .single();
    await supabase.from('feed_posts')
      .update({ comment_count: (curr?.comment_count || 0) + 1 })
      .eq('id', cleanPostId);

    addActivity(displayName, parent_id ? 'replied to a comment on' : 'commented on', 'a post').catch(() => { });

    // Notify post author if not self
    if (post && post.user_id && post.user_id !== req.user!.userId) {
      const snippet = content.trim().length > 60 ? content.trim().slice(0, 60) + '...' : content.trim();
      createNotification({
        userId: post.user_id,
        type: 'post',
        title: 'New Comment on Your Post',
        message: `${displayName} commented: "${snippet}"`,
        link: '/?post=' + cleanPostId,
      }).catch(() => { });
    }

    // If this is a reply to another comment, notify the parent comment author
    let parentCommentUserId: string | null = null;
    if (parent_id) {
      const { data: parentComment } = await supabase
        .from('feed_post_comments')
        .select('user_id')
        .eq('id', parent_id)
        .maybeSingle();

      parentCommentUserId = parentComment?.user_id || null;

      if (
        parentComment &&
        parentComment.user_id &&
        parentComment.user_id !== req.user!.userId &&
        parentComment.user_id !== post?.user_id
      ) {
        const snippet = content.trim().length > 60 ? content.trim().slice(0, 60) + '...' : content.trim();
        createNotification({
          userId: parentComment.user_id,
          type: 'post',
          title: 'New Reply to Your Comment',
          message: `${displayName} replied: "${snippet}"`,
          link: '/?post=' + req.params.id,
        }).catch(() => { });
      }
    }

    notifyMentionedUsers({
      content: content.trim(),
      actorUserId: req.user!.userId,
      actorName: displayName,
      link: '/?post=' + req.params.id,
      titlePrefix: 'You Were Mentioned in a Comment',
      explicitMentions: Array.isArray(mentions) ? mentions : [],
      excludeUserIds: [post?.user_id, parentCommentUserId],
    }).catch(() => { });

    const mentionCandidates = content.includes('@') ? await fetchAllMentionCandidateProfiles() : [];
    const mentionedProfiles = content.includes('@')
      ? matchMentionsInText(content.trim(), mentionCandidates).map(({ id, name }) => ({ id, name }))
      : [];

    res.status(201).json({
      ...comment,
      author_profile_id: profile?.id || null,
      mentioned_profiles: mentionedProfiles,
      replies: [],
      liked: false,
      user_reaction: null,
    });
  } catch (err) { next(err); }
});

// POST /api/feed/comments/:id/reaction - react to a comment with real emoji
router.post('/comments/:id/reaction', authenticate, async (req: AuthenticatedRequest, res, next) => {
  try {
    const commentId = req.params.id;
    const userId = req.user!.userId;
    const reaction = req.body.reaction || '👍';

    const { data: existing } = await supabase
      .from('feed_comment_reactions')
      .select('id, reaction_type')
      .eq('comment_id', commentId)
      .eq('user_id', userId)
      .maybeSingle();

    let liked = false;
    let userReaction: string | null = null;

    if (existing && existing.reaction_type === reaction) {
      await supabase.from('feed_comment_reactions').delete().eq('id', existing.id);
      liked = false;
      userReaction = null;
    } else if (existing) {
      await supabase.from('feed_comment_reactions').update({ reaction_type: reaction }).eq('id', existing.id);
      liked = true;
      userReaction = reaction;
    } else {
      await supabase.from('feed_comment_reactions').insert({ comment_id: commentId, user_id: userId, reaction_type: reaction });
      liked = true;
      userReaction = reaction;
    }

    const { data: allReactions } = await supabase
      .from('feed_comment_reactions')
      .select('reaction_type')
      .eq('comment_id', commentId);

    const reactionsSummary: Record<string, number> = {};
    (allReactions || []).forEach((r: any) => {
      const emoji = r.reaction_type || '👍';
      reactionsSummary[emoji] = (reactionsSummary[emoji] || 0) + 1;
    });

    const topReactions = Object.entries(reactionsSummary)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([emoji]) => emoji);

    const count = (allReactions || []).length;
    await supabase.from('feed_post_comments').update({ like_count: count }).eq('id', commentId);

    if (liked) {
      const { data: c } = await supabase
        .from('feed_post_comments')
        .select('id, user_id, post_id, content')
        .eq('id', commentId)
        .maybeSingle();

      if (c && c.user_id && c.user_id !== userId) {
        const { data: senderProfile } = await supabase
          .from('profiles')
          .select('first_name, last_name')
          .eq('user_id', userId)
          .maybeSingle();

        const senderName = senderProfile
          ? `${senderProfile.first_name || ''} ${senderProfile.last_name || ''}`.trim()
          : 'An alumnus';

        createNotification({
          userId: c.user_id,
          type: 'post',
          title: 'Reaction to Your Comment',
          message: `${senderName} reacted ${userReaction || '👍'} to your comment.`,
          link: '/?post=' + c.post_id,
        }).catch(() => { });
      }
    }

    res.json({
      liked,
      user_reaction: userReaction,
      like_count: count,
      reactions_summary: reactionsSummary,
      top_reactions: topReactions,
    });
  } catch (err) { next(err); }
});

// DELETE /api/feed/comments/:id - delete a comment
router.delete('/comments/:id', authenticate, async (req: AuthenticatedRequest, res, next) => {
  try {
    const { data: comment, error: findError } = await supabase
      .from('feed_post_comments')
      .select('id, post_id, user_id')
      .eq('id', req.params.id)
      .single();

    if (findError || !comment) throw new AppError('Comment not found', 404);

    if (comment.user_id !== req.user!.userId && req.user!.role !== 'admin') {
      throw new AppError('Unauthorized: You can only delete your own comments.', 403);
    }

    const { error } = await supabase
      .from('feed_post_comments')
      .delete()
      .eq('id', req.params.id);

    if (error) throw new AppError(error.message, 500);

    if (comment.post_id) {
      const { data: curr } = await supabase
        .from('feed_posts')
        .select('comment_count')
        .eq('id', comment.post_id)
        .single();
      await supabase.from('feed_posts')
        .update({ comment_count: Math.max(0, (curr?.comment_count || 1) - 1) })
        .eq('id', comment.post_id);
    }

    res.json({ message: 'Comment deleted' });
  } catch (err) { next(err); }
});

// POST /api/feed/:id/report - report inappropriate content
router.post('/:id/report', authenticate, async (req: AuthenticatedRequest, res, next) => {
  try {
    const postId = req.params.id;
    const userId = req.user!.userId;
    const { reason, details } = req.body;

    if (!reason || !reason.trim()) throw new AppError('Report reason is required', 400);

    const cleanReason = reason.trim();
    const cleanDetails = details ? String(details).trim() : null;

    // Verify whether this feed item is a community post or an official announcement
    const { data: feedPost } = await supabase
      .from('feed_posts')
      .select('id, title')
      .eq('id', postId)
      .maybeSingle();

    if (feedPost) {
      const { error } = await supabase
        .from('feed_post_reports')
        .insert({
          post_id: postId,
          user_id: userId,
          reason: cleanReason,
          details: cleanDetails,
        });

      if (error) {
        if (error.code === '23503') {
          throw new AppError('This post is no longer available or has been deleted.', 404);
        }
        throw new AppError(error.message, 500);
      }

      notifyAdmins({
        type: 'moderation',
        title: '⚠️ Content Moderation: Post Reported',
        message: `A community feed post was reported for "${cleanReason}". Details: "${(cleanDetails || 'None provided').slice(0, 100)}"`,
        link: '/admin/activity',
      });

      return res.status(201).json({ message: 'Report submitted. Our moderation team will review this post.' });
    }

    const { data: announcement } = await supabase
      .from('announcements')
      .select('id, title')
      .eq('id', postId)
      .maybeSingle();

    if (announcement) {
      const snippet = `Reported official announcement "${announcement.title || postId}" (ID: ${postId}) for "${cleanReason}". Details: ${cleanDetails || 'None provided'}`;
      await supabase.from('security_incidents').insert({
        reported_by: userId,
        incident_type: 'other',
        description: snippet,
        severity: 'medium',
        status: 'open',
        ip_address: req.ip || 'unknown',
        user_agent: (req.headers['user-agent'] as string) || null,
      });

      notifyAdmins({
        type: 'moderation',
        title: '⚠️ Content Moderation: Announcement Reported',
        message: `Official announcement "${announcement.title || 'Announcement'}" was reported for "${cleanReason}". Details: "${(cleanDetails || 'None provided').slice(0, 100)}"`,
        link: '/admin/activity',
      });

      return res.status(201).json({ message: 'Report submitted. Our moderation team will review this post.' });
    }

    throw new AppError('This post is no longer available or has been deleted.', 404);
  } catch (err) { next(err); }
});

// POST /api/feed/:id/share - increment share count
router.post('/:id/share', authenticate, async (req: AuthenticatedRequest, res, next) => {
  try {
    const resolvedId = getDeterministicUuid(req.params.id);
    const curr = await ensureFeedPostExists(resolvedId);
    if (!curr) throw new AppError('Post not found', 404);

    const cleanPostId = curr.id || resolvedId;
    const newCount = (curr.share_count || 0) + 1;
    await supabase
      .from('feed_posts')
      .update({ share_count: newCount })
      .eq('id', cleanPostId);

    res.json({ share_count: newCount });
  } catch (err) { next(err); }
});

// DELETE /api/feed/:id - delete a post
router.delete('/:id', authenticate, async (req: AuthenticatedRequest, res, next) => {
  try {
    const postId = req.params.id;
    const reason = ((req.body && req.body.reason) || req.query.reason) as string | undefined;
    const { data: post, error: findError } = await supabase
      .from('feed_posts')
      .select('id, user_id, title, content, author')
      .eq('id', postId)
      .single();

    if (findError || !post) throw new AppError('Post not found', 404);

    if (post.user_id !== req.user!.userId && req.user!.role !== 'admin') {
      throw new AppError('Unauthorized: You can only delete your own posts.', 403);
    }

    const isAdminDeletingOthersPost = req.user!.role === 'admin' && post.user_id && post.user_id !== req.user!.userId;
    if (isAdminDeletingOthersPost) {
      await notifyPostDeletedByAdmin({
        postId,
        postUserId: post.user_id,
        postTitle: post.title,
        postContent: post.content,
        adminReason: reason,
      });

      await logAudit(req, {
        action: 'ADMIN_DELETED_POST',
        entity: 'feed_posts',
        entityId: postId,
        actorId: req.user?.userId,
        actorName: req.user?.email || 'Administrator',
        actorRole: 'admin',
        details: {
          postId: post.id,
          author: post.author,
          authorUserId: post.user_id,
          contentSnippet: post.content?.slice(0, 150),
          title: post.title || null,
          moderationReason: reason?.trim() || 'Deleted by administrator from community feed',
        },
        severity: 'warning',
      });

      await supabase
        .from('feed_post_reports')
        .update({ status: 'resolved' })
        .eq('post_id', postId);
    }

    const { error } = await supabase.from('feed_posts').delete().eq('id', postId);
    if (error) throw new AppError(error.message, 500);

    res.json({ message: 'Post deleted successfully' });
  } catch (err) { next(err); }
});

export default router;
