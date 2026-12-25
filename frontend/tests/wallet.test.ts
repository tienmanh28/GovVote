import { describe, expect, it } from "vitest";
import { metaMaskDeepLink, walletChoices } from "../src/lib/walletEnv.ts";

describe("metaMaskDeepLink", () => {
  it("bỏ scheme, giữ route # và ghi ngôn ngữ", () => {
    expect(metaMaskDeepLink("https://govvote.pages.dev/#/proposal/3", "en")).toBe(
      "https://link.metamask.io/dapp/govvote.pages.dev/?lang=en#/proposal/3",
    );
  });

  it("thay ?lang cũ, giữ đường dẫn, cổng và tham số khác", () => {
    expect(metaMaskDeepLink("http://127.0.0.1:4173/app/?a=1&lang=en#/verify/1", "vi")).toBe(
      "https://link.metamask.io/dapp/127.0.0.1:4173/app/?a=1&lang=vi#/verify/1",
    );
  });
});

describe("walletChoices", () => {
  const generic = { id: "injected" };
  const metamask = { id: "io.metamask" };
  const rabby = { id: "io.rabby" };

  it("không ví nào công bố: dùng connector injected chung", () => {
    expect(walletChoices([generic])).toEqual([generic]);
  });

  it("nhiều ví: liệt kê từng ví, không lặp connector chung", () => {
    expect(walletChoices([generic, metamask, rabby])).toEqual([metamask, rabby]);
  });

  it("không có connector: danh sách rỗng", () => {
    expect(walletChoices([])).toEqual([]);
  });
});
