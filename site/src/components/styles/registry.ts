// Every résumé style component, by its key in settings.mjs STYLES.
import Classic from './Classic.astro';
import Board from './Board.astro';
import Workspace from './Workspace.astro';
import Profile from './Profile.astro';
import Bento from './Bento.astro';
import BentoDark from './BentoDark.astro';
import PrintResume from './PrintResume.astro';
import Redline from './Redline.astro';

export const STYLE_COMPONENTS: Record<string, any> = {
  classic: Classic, board: Board, workspace: Workspace, profile: Profile,
  bento: Bento, 'bento-dark': BentoDark, print: PrintResume, redline: Redline,
};
