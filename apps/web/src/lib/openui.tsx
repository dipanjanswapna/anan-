/**
 * OpenUI component library shared by the browser renderer and the server spec.
 * Keep this file free of server-only imports: the CLI reads it to generate
 * `openui.spec.json`, and the Admin assistant component renders with it.
 */
export { openuiChatLibrary as library } from "@openuidev/react-ui";
