import { describe, expect, it } from "vitest";
import { MAX_INSTAGRAM_POSTS, addPost, embedUrl, movePost, normalisePost, postsToShow, removePost } from "./instagram";

describe("instagram post links", () => {
  it("normalises post, reel, tv and username forms", () => {
    expect(normalisePost("https://instagram.com/p/AbC_123-x/?igsh=1")).toBe("https://www.instagram.com/p/AbC_123-x/");
    expect(normalisePost(" https://www.instagram.com/reel/REEL12345 ")).toBe("https://www.instagram.com/reel/REEL12345/");
    expect(normalisePost("https://www.instagram.com/shop.name/p/ABCDE12/")).toBe("https://www.instagram.com/p/ABCDE12/");
    expect(normalisePost("https://www.instagram.com/tv/ABCDE12/")).toBe("https://www.instagram.com/p/ABCDE12/");
  });
  it("refuses anything else", () => {
    for (const bad of ["", "http://www.instagram.com/p/ABCDE12/", "https://evil.com/p/ABCDE12/", "https://www.instagram.com.evil.com/p/ABCDE12/",
      "https://x@www.instagram.com/p/ABCDE12/", "https://www.instagram.com/shop/", "https://www.instagram.com/p/AB/", "javascript:alert(1)"]) {
      expect(normalisePost(bad)).toBeNull();
    }
  });
  it("builds the embed address", () => {
    expect(embedUrl("https://www.instagram.com/p/ABCDE12/")).toBe("https://www.instagram.com/p/ABCDE12/embed/");
    expect(embedUrl("https://evil.com/p/ABCDE12/")).toBeNull();
  });
});

describe("instagram post list", () => {
  const a = "https://www.instagram.com/p/AAAAA11/";
  const b = "https://www.instagram.com/p/BBBBB22/";
  it("adds, refuses duplicates and bad links, and stops at six", () => {
    expect(addPost([], a)).toEqual({ ok: true, posts: [a] });
    expect(addPost([a], "https://instagram.com/p/AAAAA11/")).toEqual({ ok: false, reason: "duplicate" });
    expect(addPost([], "nope")).toEqual({ ok: false, reason: "invalid" });
    const six = Array.from({ length: MAX_INSTAGRAM_POSTS }, (_, i) => `https://www.instagram.com/p/POST${i}AAA/`);
    expect(addPost(six, a)).toEqual({ ok: false, reason: "full" });
  });
  it("removes and moves", () => {
    expect(removePost([a, b], 0)).toEqual([b]);
    expect(movePost([a, b], 0, 1)).toEqual([b, a]);
    expect(movePost([a, b], 0, -1)).toEqual([a, b]);
    expect(movePost([a, b], 1, 1)).toEqual([a, b]);
  });
  it("draws only valid, distinct posts, at most six", () => {
    expect(postsToShow(undefined)).toEqual([]);
    expect(postsToShow([a, a, "https://evil.com/p/ABCDE12/", b])).toEqual([a, b]);
    expect(postsToShow(Array.from({ length: 9 }, (_, i) => `https://www.instagram.com/p/POST${i}AAA/`))).toHaveLength(6);
  });
});
