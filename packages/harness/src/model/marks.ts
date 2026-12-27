/**
 * The marks that a chat template is made of. The server reads the whole prompt at once, so one of them standing in a
 * file would end the message there, and what follows it would be read as if the app had written it.
 */
const MARK = /<(?=\||\/?(?:think|tool_call|tool_response|s|unk|tts_\w+)>)/g;

/** The same text with nothing in it that the model takes for a mark: « <|end|> » becomes « ‹|end|> ». */
export const withoutMarks = (text: string): string => text.replace(MARK, "‹");
