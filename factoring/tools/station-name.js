// A country prefix belongs to the display name; ownership is a trailing suffix.
export function parseStationName(value) {
 const text=value.trim();
 const match=/^(.+?)\s*\[([^\[\]]+)\]$/.exec(text);
 return match?{name:match[1].trim(),company:match[2].trim()}:{name:text,company:"Undetermined"};
}
