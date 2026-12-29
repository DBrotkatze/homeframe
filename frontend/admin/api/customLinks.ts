/** Admin API: custom links (backend api/custom_links.py, #339). The links are the board's own and save with it. */

import { request } from './http';

/** One of Home Assistant's sidebar pages, as a link a board could hold. */
export interface HaPanel {
  title: string;
  url: string;
  path: string;
}

export const customLinksApi = {
  /** Home Assistant's sidebar pages that are an app's or a dashboard's own, by title. */
  haPanels: () => request<{ panels: HaPanel[]; base: string }>('GET', '/api/links/ha-panels'),
};
