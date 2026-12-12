type Face = 'look' | 'happy' | 'sad' | 'shy';
/** A line for each empty screen. The plain title always says what is missing; this only adds some character. */
const quips: Record<string, [line: string, face: Face]> = {
  'No students yet': ['Zero nodes on the network. The main characters are still loading.', 'look'],
  'No stock registered yet': ['404: components not found. Even the Wi-Fi is bored.', 'look'],
  'The catalogue is empty': ['No components, no plot. Even the ESP32 has no one to ping.', 'look'],
  'No packets yet': ['Packet loss: 100%. Nothing ever got sent.', 'look'],
  'No projects yet': ['All that Wi-Fi and nobody is building? Be so for real.', 'look'],
  'No activity yet': ['Serial monitor is open. It is giving silence.', 'shy'],
  'No storage boxes yet': ['Homeless sensors. Give them a drawer, bestie.', 'sad'],
  'No categories yet': ['Unsorted era. Time to label the chaos.', 'look'],
  'No notifications yet': ['Inbox on deep sleep mode. Peace.', 'shy'],
  'No adjustments': ['Counts are calibrated. No cap.', 'happy'],
  'No photos yet': ['Camera module says: pics or it did not happen.', 'look'],
  'No updates yet': ['No signal from this build. Drop some lore.', 'look'],
  'Nothing to return': ['Everything is back on the bench. Huge W.', 'happy'],
  'Nothing is waiting to come back': ['Every component made it home. Huge W.', 'happy'],
  'Nothing is below its minimum': ['Stock levels are thriving. We love to see it.', 'happy'],
  'No previous issues': ['Clean log file. Fresh start.', 'happy'],
  'Not on a project yet': ['Free agent. Somebody pair with this device.', 'look'],
  'Not issued yet': ['Still mint. Waiting for its first pairing.', 'look'],
  'Nothing issued yet': ['The relay has not clicked yet.', 'look'],
  'No components issued to this project yet': ['Big idea, zero hardware. Go scan something.', 'look'],
  'Nothing has been issued yet': ['The graph is flat because the lab is asleep.', 'shy'],
  'No project has consumed components yet': ['No LEDs were harmed. So far.', 'happy'],
  'You are offline': ['Connection ghosted us. Classic Wi-Fi behaviour.', 'sad'],
};
const missed = [
  'Sensor checked twice. It is giving 404.',
  'Pinged everything. Left on read.',
  'No signal on that frequency. Try another one.',
  'The radar came back empty. Plot twist.',
];
export function quipFor(title: string): [line: string, face: Face] | null {
  if (quips[title]) return quips[title];
  if (/match$/.test(title)) return [missed[title.length % missed.length]!, 'sad'];
  if (/could not|stopped working/.test(title)) return ['Short circuit somewhere. Not your fault.', 'sad'];
  if (/ is empty$/.test(title)) return ['This packet understood the assignment and left.', 'shy'];
  return /^(No|Nothing)/.test(title) ? ['No data in this channel yet. Buffering its debut.', 'look'] : null;
}
