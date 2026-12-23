/** The lab's real article, as the saved page's HTML text (wxt.config.ts; empty outside the lab build). */
declare module "virtual:lab-article" {
  const html: string;
  export default html;
}
