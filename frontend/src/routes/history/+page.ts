import { redirect } from '@sveltejs/kit';

/** Clock and calendar are one page now; old links (mails, notifications, bookmarks) keep their day. */
export function load({ url }: { url: URL }) {
	redirect(307, `/${url.search}`);
}
