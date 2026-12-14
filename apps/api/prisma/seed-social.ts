/**
 * Demo ANAN Social Studio content.
 *
 * The storefront seed created stores and products, but the Social feed stayed
 * empty because no creator profile, post, story or hashtag existed. Every
 * public social surface (`/social`, `/explore`, `/reels`, `/social/p/[id]`,
 * creator profiles, search) therefore only ever rendered its empty state.
 *
 * This seed is idempotent: users, creator profiles, posts, follows and
 * engagement rows are upserted from stable keys, media rows are replaced and
 * hashtag counters are recomputed. It never invents a moderation decision —
 * every post is seeded as PUBLISHED with `reviewedAt` set, which is exactly the
 * state an approved post has after review.
 *
 * Media is referenced by absolute URL, the same contract the storefront
 * catalogue seed uses for demo images, so no S3 bucket is required locally.
 */

import { PrismaClient, type Prisma } from "@prisma/client";

const prisma = new PrismaClient();

const image = (photoId: string, width = 1080) =>
  `https://images.unsplash.com/${photoId}?auto=format&fit=crop&w=${width}&q=80`;

const VIDEO_BBB =
  "https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/720/Big_Buck_Bunny_720_10s_1MB.mp4";
const VIDEO_FLOWER =
  "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4";

type CreatorSeed = {
  phone: string;
  handle: string;
  displayName: string;
  bio: string;
  avatarUrl: string;
  coverUrl: string;
  verified: boolean;
};

const creators: CreatorSeed[] = [
  {
    phone: "+8801700000101",
    handle: "ayesha.styles",
    displayName: "Ayesha Rahman",
    bio: "Dhaka-based stylist. Handloom, jamdani and everyday desi fits — styled for real life.",
    avatarUrl: image("photo-1524504388940-b1c1722653e1", 320),
    coverUrl: image("photo-1445205170230-053b83016050", 1600),
    verified: true,
  },
  {
    phone: "+8801700000102",
    handle: "rafi.tech",
    displayName: "Rafiul Islam",
    bio: "Honest gadget reviews from Dhaka. Desk setups, audio and the small things that matter.",
    avatarUrl: image("photo-1500648767791-00dcc994a43e", 320),
    coverUrl: image("photo-1593642702821-c8da6771f0c6", 1600),
    verified: true,
  },
  {
    phone: "+8801700000103",
    handle: "nusrat.home",
    displayName: "Nusrat Jahan",
    bio: "Small-space home makeovers, warm kitchens and slow living in Dhaka.",
    avatarUrl: image("photo-1517841905240-472988babdf9", 320),
    coverUrl: image("photo-1493663284031-b7e3aefcae8e", 1600),
    verified: false,
  },
  {
    phone: "+8801700000104",
    handle: "tasnim.glow",
    displayName: "Tasnim Akter",
    bio: "Skincare that survives Dhaka humidity. Ingredient-first, no filter.",
    avatarUrl: image("photo-1534528741775-53994a69daeb", 320),
    coverUrl: image("photo-1522335789203-aabd1fc54bc9", 1600),
    verified: true,
  },
  {
    phone: "+8801700000105",
    handle: "sabbir.reels",
    displayName: "Sabbir Hasan",
    bio: "Monsoon streets, street food and short reels from around Bangladesh.",
    avatarUrl: image("photo-1507003211169-0a1dd7228f2d", 320),
    coverUrl: image("photo-1504674900247-0877df9cc836", 1600),
    verified: false,
  },
];

type PostSeed = {
  clientPostId: string;
  creator: string;
  mediaType: "IMAGE" | "VIDEO";
  mediaUrl: string;
  caption: string;
  contentType: "IMAGE" | "VIDEO" | "REVIEW" | "TUTORIAL" | "UNBOXING" | "RECOMMENDATION" | "ANNOUNCEMENT";
  location?: string;
  language?: string;
  ageHours: number;
  views: number;
  shares: number;
  hashtags: string[];
  productSlugs?: string[];
  likes: string[];
  saves?: string[];
  comments?: { author: string; body: string }[];
};

const posts: PostSeed[] = [
  {
    clientPostId: "demo-social-post-01",
    creator: "ayesha.styles",
    mediaType: "IMAGE",
    mediaUrl: image("photo-1610030469983-98e550d6193c"),
    caption: "Jamdani season is here. A soft indigo drape, a plain gold bangle and nothing else needed. #jamdani #desi",
    contentType: "RECOMMENDATION",
    location: "Dhaka, Bangladesh",
    ageHours: 5,
    views: 1840,
    shares: 42,
    hashtags: ["jamdani", "desi", "style"],
    productSlugs: ["indigo-jamdani-saree"],
    likes: ["+8801700000000", "+8801700000102", "+8801700000103", "+8801700000104"],
    saves: ["+8801700000103"],
    comments: [
      { author: "+8801700000103", body: "The drape is perfect — saving this for the next family function." },
      { author: "+8801700000000", body: "Is the blouse piece included?" },
    ],
  },
  {
    clientPostId: "demo-social-post-02",
    creator: "ayesha.styles",
    mediaType: "IMAGE",
    mediaUrl: image("photo-1596755094514-f87e34085b2c"),
    caption: "Eid panjabi, but make it breathable. Handloom cotton holds its shape through a full day of visiting.",
    contentType: "IMAGE",
    location: "Old Dhaka",
    ageHours: 19,
    views: 1210,
    shares: 18,
    hashtags: ["eid", "panjabi", "handloom"],
    productSlugs: ["handloom-cotton-panjabi"],
    likes: ["+8801700000000", "+8801700000105"],
    comments: [{ author: "+8801700000105", body: "Finally a panjabi that does not feel like a heater." }],
  },
  {
    clientPostId: "demo-social-post-03",
    creator: "rafi.tech",
    mediaType: "IMAGE",
    mediaUrl: image("photo-1505740420928-5e560c06d30e"),
    caption: "Three weeks with these over-ears: the ANC is genuinely good on a bus, the clamp force is not. Full notes in comments.",
    contentType: "REVIEW",
    location: "Dhanmondi",
    ageHours: 30,
    views: 2760,
    shares: 61,
    hashtags: ["audio", "gadgets", "review"],
    likes: ["+8801700000000", "+8801700000101", "+8801700000104"],
    comments: [
      { author: "+8801700000000", body: "How is the mic on calls?" },
      { author: "+8801700000102", body: "Better than the price suggests — tested it on a CNG ride." },
    ],
  },
  {
    clientPostId: "demo-social-post-04",
    creator: "rafi.tech",
    mediaType: "VIDEO",
    mediaUrl: VIDEO_BBB,
    caption: "A 10-second desk reset. One cable tray, one light, and the setup finally looks intentional. #workspace #reel",
    contentType: "VIDEO",
    location: "Dhaka",
    ageHours: 8,
    views: 5320,
    shares: 120,
    hashtags: ["workspace", "reel", "gadgets"],
    likes: ["+8801700000000", "+8801700000101", "+8801700000103", "+8801700000105"],
    saves: ["+8801700000000"],
  },
  {
    clientPostId: "demo-social-post-05",
    creator: "nusrat.home",
    mediaType: "IMAGE",
    mediaUrl: image("photo-1519710164239-da123dc03ef4"),
    caption: "A 7-foot kitchen counter, two people cooking, zero chaos. Hooks where the mess actually happens.",
    contentType: "TUTORIAL",
    location: "Mirpur",
    ageHours: 44,
    views: 980,
    shares: 22,
    hashtags: ["homedecor", "kitchen", "slowliving"],
    likes: ["+8801700000101", "+8801700000104"],
    comments: [{ author: "+8801700000101", body: "The hook placement is such a small change with a huge effect." }],
  },
  {
    clientPostId: "demo-social-post-06",
    creator: "nusrat.home",
    mediaType: "IMAGE",
    mediaUrl: image("photo-1556909212-d5b604d0c90d"),
    caption: "Ceramics that survived a year of everyday chai. Buy fewer, use them daily.",
    contentType: "RECOMMENDATION",
    ageHours: 62,
    views: 760,
    shares: 11,
    hashtags: ["ceramics", "slowliving", "home"],
    likes: ["+8801700000000", "+8801700000103"],
  },
  {
    clientPostId: "demo-social-post-07",
    creator: "tasnim.glow",
    mediaType: "IMAGE",
    mediaUrl: image("photo-1556228720-195a672e8a03"),
    caption: "Humidity-proof routine for Dhaka summer: gel cleanser, niacinamide, gel moisturiser and SPF. That is it.",
    contentType: "TUTORIAL",
    location: "Gulshan",
    ageHours: 12,
    views: 3410,
    shares: 88,
    hashtags: ["skincare", "glow", "summer"],
    likes: ["+8801700000000", "+8801700000101", "+8801700000103", "+8801700000105"],
    saves: ["+8801700000101", "+8801700000103"],
    comments: [{ author: "+8801700000103", body: "Niacinamide was the missing piece for me too." }],
  },
  {
    clientPostId: "demo-social-post-08",
    creator: "tasnim.glow",
    mediaType: "IMAGE",
    mediaUrl: image("photo-1596462502278-27bfdc403348"),
    caption: "Five-minute wedding-guest face. One base, one bronze, one lip — all drugstore, all refillable.",
    contentType: "IMAGE",
    ageHours: 26,
    views: 2650,
    shares: 47,
    hashtags: ["makeup", "beauty", "wedding"],
    likes: ["+8801700000000", "+8801700000101"],
  },
  {
    clientPostId: "demo-social-post-09",
    creator: "sabbir.reels",
    mediaType: "VIDEO",
    mediaUrl: VIDEO_FLOWER,
    caption: "Ten seconds of calm in the middle of a Dhaka afternoon. Turn the sound on. #dhaka #reel",
    contentType: "VIDEO",
    location: "Hatirjheel",
    ageHours: 3,
    views: 7210,
    shares: 210,
    hashtags: ["dhaka", "reel", "monsoon"],
    likes: ["+8801700000000", "+8801700000101", "+8801700000102", "+8801700000103", "+8801700000104"],
    saves: ["+8801700000101"],
  },
  {
    clientPostId: "demo-social-post-10",
    creator: "sabbir.reels",
    mediaType: "VIDEO",
    mediaUrl: VIDEO_BBB,
    caption: "Street food crawl, part one. Fuchka first, always. #streetfood #dhaka",
    contentType: "VIDEO",
    location: "Dhanmondi 27",
    ageHours: 52,
    views: 4980,
    shares: 95,
    hashtags: ["streetfood", "dhaka", "food"],
    likes: ["+8801700000000", "+8801700000102", "+8801700000105"],
  },
  {
    clientPostId: "demo-social-post-11",
    creator: "ayesha.styles",
    mediaType: "IMAGE",
    mediaUrl: image("photo-1515886657613-9f3515b0c78f"),
    caption: "Everyday kurti, three ways. One piece, three looks, zero new shopping after this.",
    contentType: "RECOMMENDATION",
    ageHours: 70,
    views: 1520,
    shares: 26,
    hashtags: ["ootd", "kurti", "style"],
    productSlugs: ["printed-cotton-kurti"],
    likes: ["+8801700000000", "+8801700000103"],
  },
  {
    clientPostId: "demo-social-post-12",
    creator: "rafi.tech",
    mediaType: "IMAGE",
    mediaUrl: image("photo-1546435770-a3e426bf472b"),
    caption: "The under-৳5,000 desk that does not look like it. Monitor stand is a wooden chopping board — works.",
    contentType: "TUTORIAL",
    ageHours: 94,
    views: 1130,
    shares: 19,
    hashtags: ["workspace", "budget", "gadgets"],
    likes: ["+8801700000101", "+8801700000105"],
  },
];

const stories = [
  { creator: "ayesha.styles", mediaUrl: image("photo-1521572163474-6864f9cf17ab"), caption: "New handloom drop today", productSlug: "handloom-cotton-panjabi" },
  { creator: "rafi.tech", mediaUrl: image("photo-1495474472287-4d71bcdd2085"), caption: "Desk reset, part two" },
  { creator: "nusrat.home", mediaUrl: image("photo-1493663284031-b7e3aefcae8e"), caption: "Cosy corner reveal" },
  { creator: "tasnim.glow", mediaUrl: image("photo-1522335789203-aabd1fc54bc9"), caption: "SPF reapplication check" },
  { creator: "sabbir.reels", mediaUrl: image("photo-1512621776951-a57141f2eefd"), caption: "Today's street food stop", productSlug: undefined },
];

async function upsertUser(phone: string, name: string) {
  return prisma.user.upsert({
    where: { phone },
    update: { name, isActive: true },
    create: {
      phone,
      normalizedPhone: phone,
      name,
      role: "CUSTOMER",
      isActive: true,
      phoneVerifiedAt: new Date(),
    },
    select: { id: true, phone: true },
  });
}

export async function seedSocial() {
  const users = new Map<string, { id: string; phone: string }>();
  for (const account of creators) {
    users.set(account.handle, await upsertUser(account.phone, account.displayName));
  }
  // The demo shopper drives the signed-in states (likes, saves, notifications).
  const shopper = await prisma.user.findFirst({ where: { phone: "+8801700000000" }, select: { id: true, phone: true } });
  if (shopper) users.set("shopper", shopper);

  const profiles = new Map<string, string>();
  for (const creator of creators) {
    const user = users.get(creator.handle);
    if (!user) continue;
    const profile = await prisma.creatorProfile.upsert({
      where: { userId: user.id },
      update: {
        handle: creator.handle,
        displayName: creator.displayName,
        bio: creator.bio,
        avatarUrl: creator.avatarUrl,
        coverUrl: creator.coverUrl,
        verifiedAt: creator.verified ? new Date("2026-01-15T10:00:00Z") : null,
      },
      create: {
        userId: user.id,
        handle: creator.handle,
        displayName: creator.displayName,
        bio: creator.bio,
        avatarUrl: creator.avatarUrl,
        coverUrl: creator.coverUrl,
        verifiedAt: creator.verified ? new Date("2026-01-15T10:00:00Z") : null,
      },
      select: { id: true },
    });
    profiles.set(creator.handle, profile.id);
  }

  const productSlugs = [...new Set(posts.flatMap((post) => post.productSlugs ?? []))];
  const products = await prisma.product.findMany({
    where: { slug: { in: productSlugs } },
    select: { id: true, slug: true },
  });
  const productIdBySlug = new Map(products.map((product) => [product.slug, product.id]));

  const postIds = new Map<string, string>();
  for (const post of posts) {
    const creatorProfileId = profiles.get(post.creator);
    if (!creatorProfileId) continue;
    const createdAt = new Date(Date.now() - post.ageHours * 3_600_000);
    const data = {
      mediaType: post.mediaType,
      mediaUrl: post.mediaUrl,
      caption: post.caption,
      contentType: post.contentType,
      audience: "PUBLIC" as const,
      location: post.location ?? null,
      language: post.language ?? "en",
      viewCount: post.views,
      shareCount: post.shares,
      status: "PUBLISHED" as const,
      publishedAt: createdAt,
      createdAt,
      reviewedAt: createdAt,
    } satisfies Prisma.SocialPostUpdateInput;
    const saved = await prisma.socialPost.upsert({
      where: { creatorProfileId_clientPostId: { creatorProfileId, clientPostId: post.clientPostId } },
      update: data,
      create: { ...data, creatorProfileId, clientPostId: post.clientPostId },
      select: { id: true },
    });
    postIds.set(post.clientPostId, saved.id);

    await prisma.socialMedia.deleteMany({ where: { postId: saved.id } });
    await prisma.socialMedia.create({
      data: {
        postId: saved.id,
        mediaType: post.mediaType,
        mediaUrl: post.mediaUrl,
        altText: post.caption.slice(0, 120),
        sortOrder: 0,
        status: "READY",
      },
    });

    await prisma.socialPostHashtag.deleteMany({ where: { postId: saved.id } });
    for (const tag of post.hashtags) {
      const hashtag = await prisma.socialHashtag.upsert({
        where: { tag },
        update: {},
        create: { tag },
        select: { id: true },
      });
      await prisma.socialPostHashtag.create({ data: { postId: saved.id, hashtagId: hashtag.id } }).catch(() => undefined);
    }

    for (const phone of post.likes) {
      const user = [...users.values()].find((candidate) => candidate.phone === phone);
      if (!user) continue;
      await prisma.socialPostLike.upsert({
        where: { userId_postId: { postId: saved.id, userId: user.id } },
        update: {},
        create: { postId: saved.id, userId: user.id },
      });
    }
    for (const phone of post.saves ?? []) {
      const user = [...users.values()].find((candidate) => candidate.phone === phone);
      if (!user) continue;
      await prisma.socialPostSave.upsert({
        where: { userId_postId: { userId: user.id, postId: saved.id } },
        update: {},
        create: { postId: saved.id, userId: user.id },
      });
    }
    for (const comment of post.comments ?? []) {
      const user = [...users.values()].find((candidate) => candidate.phone === comment.author);
      if (!user) continue;
      const existing = await prisma.socialPostComment.findFirst({
        where: { postId: saved.id, userId: user.id, body: comment.body },
        select: { id: true },
      });
      if (!existing) {
        await prisma.socialPostComment.create({
          data: { postId: saved.id, userId: user.id, body: comment.body, status: "PUBLISHED" },
        });
      }
    }

    await prisma.socialPostProduct.deleteMany({ where: { postId: saved.id } });
    for (const slug of post.productSlugs ?? []) {
      const productId = productIdBySlug.get(slug);
      if (productId) {
        await prisma.socialPostProduct.create({ data: { postId: saved.id, productId } }).catch(() => undefined);
      }
    }
  }

  // Recompute hashtag counters from the links that actually exist.
  const tags = await prisma.socialHashtag.findMany({ select: { id: true, tag: true } });
  for (const tag of tags) {
    const postCount = await prisma.socialPostHashtag.count({
      where: { hashtagId: tag.id, post: { status: "PUBLISHED", deletedAt: null, archivedAt: null } },
    });
    await prisma.socialHashtag.update({ where: { id: tag.id }, data: { postCount } });
  }

  // The demo shopper follows every creator so the Following tab has content.
  for (const creatorProfileId of profiles.values()) {
    if (!shopper) break;
    await prisma.creatorFollow.upsert({
      where: { followerUserId_creatorProfileId: { followerUserId: shopper.id, creatorProfileId } },
      update: {},
      create: { followerUserId: shopper.id, creatorProfileId },
    });
  }

  for (const story of stories) {
    const creatorProfileId = profiles.get(story.creator);
    if (!creatorProfileId) continue;
    const productId = story.productSlug ? productIdBySlug.get(story.productSlug) : undefined;
    const existing = await prisma.socialStory.findFirst({
      where: { creatorProfileId, caption: story.caption },
      select: { id: true },
    });
    const expiresAt = new Date(Date.now() + 20 * 3_600_000);
    const data = {
      mediaType: "IMAGE" as const,
      mediaUrl: story.mediaUrl,
      caption: story.caption,
      status: "ACTIVE" as const,
      expiresAt,
      productId: productId ?? null,
    };
    if (existing) {
      await prisma.socialStory.update({ where: { id: existing.id }, data });
    } else {
      await prisma.socialStory.create({ data: { ...data, creatorProfileId } });
    }
  }

  // A few notifications for the signed-in demo shopper.
  if (shopper) {
    const notifications = [
      { type: "LIKE", message: "Ayesha Rahman liked your comment on a jamdani post.", postId: postIds.get("demo-social-post-01"), read: true },
      { type: "FOLLOW", message: "Sabbir Hasan started following you.", postId: null, read: false },
      { type: "COMMENT", message: "Nusrat Jahan replied to your comment about kitchen hooks.", postId: postIds.get("demo-social-post-05"), read: false },
    ];
    for (const item of notifications) {
      const existing = await prisma.socialNotification.findFirst({
        where: { recipientUserId: shopper.id, message: item.message },
        select: { id: true },
      });
      if (!existing) {
        await prisma.socialNotification.create({
          data: {
            recipientUserId: shopper.id,
            type: item.type,
            message: item.message,
            postId: item.postId ?? null,
            readAt: item.read ? new Date() : null,
          },
        });
      }
    }
  }

  const [creatorCount, postCount, storyCount] = await Promise.all([
    prisma.creatorProfile.count(),
    prisma.socialPost.count({ where: { status: "PUBLISHED" } }),
    prisma.socialStory.count({ where: { status: "ACTIVE" } }),
  ]);
  console.log(`Seeded Social Studio: ${creatorCount} creators, ${postCount} published posts, ${storyCount} active stories.`);
}

async function main() {
  await seedSocial();
}

const invokedDirectly = process.argv[1]?.includes("seed-social");
if (invokedDirectly) {
  main()
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
