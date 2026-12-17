// The provider issues request references as REQ-XXXXXX. Typed input may leave out the hyphen;
// our own text shows the code without it. The provider's value (and the API) keeps the hyphen.

/** Display only: "REQ-A1B2C3" reads "REQA1B2C3". */
export const shownRef = (ref) => String(ref ?? "").replace(/-/g, "");

/** Accepts the code with or without its hyphen, in any case. Returns the provider's form, or "" if it is not one. */
export const canonRef = (typed) => {
  const m = /^REQ-?([0-9A-F]{6})$/.exec(String(typed ?? "").trim().toUpperCase());
  return m ? `REQ-${m[1]}` : "";
};
