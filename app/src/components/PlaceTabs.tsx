// Záložky na stránke miesta (T4-09): Informácie / Príbeh miesta. Čisto CSS (rádiá + label), takže
// funguje aj bez JavaScriptu, obe časti sú v HTML a šípkami sa prepína natívne cez rádiá.
import type { ReactNode } from 'react';

export default function PlaceTabs({ label, infoTitle, storyTitle, info, story }: {
  label: string;
  infoTitle: string;
  storyTitle: string;
  info: ReactNode;
  story: ReactNode;
}) {
  return (
    <div className="tabs" role="group" aria-label={label}>
      <input type="radio" name="place-tab" id="tab-info" className="tab-radio" defaultChecked />
      <input type="radio" name="place-tab" id="tab-story" className="tab-radio" />
      <div className="tab-list">
        <label htmlFor="tab-info">{infoTitle}</label>
        <label htmlFor="tab-story">{storyTitle}</label>
      </div>
      <div className="tab-panel panel-info">{info}</div>
      <div className="tab-panel panel-story">{story}</div>
    </div>
  );
}
