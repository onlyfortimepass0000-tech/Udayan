// "Find the artist within you" — a 3-question visual quiz.
// Music archetypes borrow from the MUSIC preference model (mellow / contemporary / sophisticated / intense) and Spotify-style
// listening personalities; art archetypes from art-quiz dimensions (palette, line, light, subject, realism).
// Each answer carries one archetype key; the winner is the most-picked key (ties → the last answer).

export const QUIZZES = {
  music: {
    noun: 'listener',
    questions: [
      { id: 'evening', prompt: 'It’s 7 pm. Where does your perfect evening happen?', options: [
        { key: 'soul', label: 'Window seat, rain, a hot chai', scene: 'rain' },
        { key: 'groove', label: 'Rooftop, string lights, loud laughs', scene: 'rooftop' },
        { key: 'raga', label: 'A candle-lit mehfil, harmonium in the air', scene: 'mehfil' },
        { key: 'spark', label: 'Packed gig, lights, everyone shouting', scene: 'gig' } ] },
      { id: 'colour', prompt: 'Pick the colour of your sound.', options: [
        { key: 'soul', label: 'Midnight indigo', orb: ['#7a8cff', '#1a2260'] },
        { key: 'groove', label: 'Honey gold', orb: ['#ffd36a', '#f08a1c'] },
        { key: 'raga', label: 'Saffron & vermilion', orb: ['#ff9a3d', '#b3261e'] },
        { key: 'spark', label: 'Electric magenta', orb: ['#ff4fb0', '#5b1bd6'] } ] },
      { id: 'song', prompt: 'Your favourite song comes on. You…', options: [
        { key: 'soul', label: 'Close my eyes and feel every word', icon: 'eyeoff' },
        { key: 'groove', label: 'Can’t sit still — I’m dancing', icon: 'dance' },
        { key: 'raga', label: 'Hum along, notice every note', icon: 'wave' },
        { key: 'spark', label: 'Turn it up and sing at full volume', icon: 'megaphone' } ] },
    ],
    results: {
      soul: { name: 'The Midnight Storyteller', short: 'Storyteller', tagline: 'You feel first, listen second.', blurb: 'Lyrics land in your chest before they reach your head. You collect songs the way other people collect memories — and you’re the one who goes quiet when the good part starts.', traits: ['Deep listener', 'Lyric-first', 'Candle-light energy'], grad: ['#3b4fd6', '#12163f'], ic: 'moon', match: 'Guitar or Keyboard & Piano', cta: 'a Guitar / Keyboard trial class' },
      groove: { name: 'The Rooftop Groove-Maker', short: 'Groove-Maker', tagline: 'Your foot taps before the beat drops.', blurb: 'Rhythm lives in your shoulders. You’re the reason the playlist gets better and the dance floor fills up — music, to you, is something you do together.', traits: ['Natural rhythm', 'Crowd-lifter', 'Playlist person'], grad: ['#ff9a2e', '#d83a6a'], ic: 'sun', match: 'Dance or Tabla', cta: 'a Dance / Tabla trial class' },
      raga: { name: 'The Raga Romantic', short: 'Raga Romantic', tagline: 'You hear the Sa in every silence.', blurb: 'You love craft, patience and the old way of doing things beautifully. Give you a slow alaap and an hour and you’re happier than anyone in the room.', traits: ['Craft-lover', 'Patient ear', 'Old soul'], grad: ['#c2331f', '#4a0e1c'], ic: 'wave', match: 'Classical Vocal', cta: 'a Classical Vocal trial class' },
      spark: { name: 'The Wild Spark', short: 'Wild Spark', tagline: 'Volume is a love language.', blurb: 'Raw beats polished, loud beats polite. You’re drawn to the new, the original and the slightly dangerous — and you were born for a stage.', traits: ['Fearless', 'Stage-hungry', 'Original'], grad: ['#ff3d9a', '#4b1fc4'], ic: 'bolt', match: 'Guitar or Vocals', cta: 'a Guitar / Vocal trial class' },
    },
  },
  art: {
    noun: 'creator',
    questions: [
      { id: 'canvas', prompt: 'Pick the canvas you’d walk into.', options: [
        { key: 'dreamer', label: 'Misty hills in soft watercolour', scene: 'mist' },
        { key: 'pattern', label: 'A mandala that never ends', scene: 'mandala' },
        { key: 'bold', label: 'Shapes and colour, no rules', scene: 'splash' },
        { key: 'observer', label: 'A still life, every detail true', scene: 'still' } ] },
      { id: 'palette', prompt: 'Which palette is yours?', options: [
        { key: 'dreamer', label: 'Dusk blues & lilac', orb: ['#a9b4ff', '#4b3f9e'] },
        { key: 'pattern', label: 'Terracotta & teal', orb: ['#e0763d', '#14695c'] },
        { key: 'bold', label: 'Red, yellow, ultramarine', orb: ['#ffd23d', '#d6261e'] },
        { key: 'observer', label: 'Graphite & sepia', orb: ['#c9b79c', '#4a3b2c'] } ] },
      { id: 'studio', prompt: 'Your studio corner looks like…', options: [
        { key: 'dreamer', label: 'A window, soft light, chai', icon: 'moon' },
        { key: 'pattern', label: 'Fine-liners sorted by size', icon: 'sparkle' },
        { key: 'bold', label: 'Happy chaos, paint everywhere', icon: 'flame' },
        { key: 'observer', label: 'One subject, hours of looking', icon: 'eye' } ] },
    ],
    results: {
      dreamer: { name: 'The Watercolour Dreamer', short: 'Watercolour Dreamer', tagline: 'You paint the feeling, not the thing.', blurb: 'Soft edges, drifting light and a mood you can’t quite name — that’s your world. You trust the water and let the colours find each other.', traits: ['Mood-maker', 'Light-chaser', 'Gentle hands'], grad: ['#6f78e8', '#2a2467'], ic: 'moon', match: 'Drawing & Painting', cta: 'a Drawing & Painting trial class' },
      pattern: { name: 'The Pattern Weaver', short: 'Pattern Weaver', tagline: 'Where others see a blank page, you see a rhythm.', blurb: 'Madhubani, mandalas, fine lines that turn into something astonishing. Patience is your superpower and symmetry is your happy place.', traits: ['Patient hands', 'Detail-lover', 'Rhythm in lines'], grad: ['#d9622b', '#0f5c50'], ic: 'sparkle', match: 'Drawing & Painting', cta: 'a Drawing & Painting trial class' },
      bold: { name: 'The Bold Expressionist', short: 'Bold Expressionist', tagline: 'Colour, turned all the way up.', blurb: 'You paint like you talk — loudly, honestly, with your whole arm. Rules are suggestions; the canvas is a stage.', traits: ['Fearless colour', 'Big gestures', 'Zero apologies'], grad: ['#ff7a1a', '#c4162a'], ic: 'flame', match: 'Drawing & Painting', cta: 'a Drawing & Painting trial class' },
      observer: { name: 'The Quiet Observer', short: 'Quiet Observer', tagline: 'You notice what everyone else walks past.', blurb: 'A pear, a shadow, the way light sits on a glass. You draw what’s truly there — and somehow make it feel more real than real.', traits: ['Sharp eye', 'Calm focus', 'Truth in detail'], grad: ['#8a7358', '#2e241a'], ic: 'eye', match: 'Sunday Sketch Club', cta: 'a Sunday Sketch Club trial' },
    },
  },
  dance: {
    noun: 'mover',
    questions: [
      { id: 'floor', prompt: 'The music starts. Where do you want to be?', options: [
        { key: 'flow', label: 'Barefoot, eyes closed, drifting', icon: 'wave' },
        { key: 'beat', label: 'Right in the middle of the crowd', icon: 'friends' },
        { key: 'grace', label: 'Centre stage, every step planned', icon: 'sparkle' },
        { key: 'fire', label: 'Front row, going all out', icon: 'flame' } ] },
      { id: 'colour', prompt: 'Pick the colour of your movement.', options: [
        { key: 'flow', label: 'Ocean teal', orb: ['#7be0cf', '#0e5a63'] },
        { key: 'beat', label: 'Sunset gold', orb: ['#ffd36a', '#f08a1c'] },
        { key: 'grace', label: 'Rose & ivory', orb: ['#ffd6e0', '#c2506f'] },
        { key: 'fire', label: 'Blazing red', orb: ['#ff7a3d', '#a3121e'] } ] },
      { id: 'move', prompt: 'Your signature move is…', options: [
        { key: 'flow', label: 'A slow, rolling wave', icon: 'wave' },
        { key: 'beat', label: 'A bouncy groove on the beat', icon: 'music' },
        { key: 'grace', label: 'A clean, perfect spin', icon: 'star' },
        { key: 'fire', label: 'A big jump nobody expected', icon: 'bolt' } ] },
    ],
    results: {
      flow: { name: 'The Flow Spirit', short: 'Flow Spirit', tagline: 'You move like water.', blurb: 'You feel the music in your whole body and let it carry you. Contemporary and freestyle are your natural home — expressive, soft and a little bit magic.', traits: ['Expressive', 'Fluid', 'Feels the music'], grad: ['#1fb89a', '#0f3f6b'], ic: 'wave', match: 'Dance', cta: 'a Dance trial class' },
      beat: { name: 'The Beat Rider', short: 'Beat Rider', tagline: 'The rhythm finds you first.', blurb: 'Your timing is instinct. You’re the reason a group of friends ends up dancing — grooves, hip-hop and Bollywood beats all feel like home.', traits: ['Rhythm in your bones', 'Crowd-lifter', 'Always on beat'], grad: ['#ff9a2e', '#d83a6a'], ic: 'music', match: 'Dance', cta: 'a Dance trial class' },
      grace: { name: 'The Graceful Classic', short: 'Graceful Classic', tagline: 'Every step has a story.', blurb: 'You love precision, posture and technique. Classical and semi-classical forms reward exactly the patience and polish you already have.', traits: ['Precise', 'Elegant', 'Patient'], grad: ['#d96a8a', '#5a1b3f'], ic: 'sparkle', match: 'Dance', cta: 'a Dance trial class' },
      fire: { name: 'The Fire Performer', short: 'Fire Performer', tagline: 'Born for the spotlight.', blurb: 'Big energy, big moves, zero shyness. Give you a stage and a beat and you light the whole room — high-energy and performance styles were made for you.', traits: ['Fearless', 'High-energy', 'Stage-hungry'], grad: ['#ff5a2e', '#8a0f2a'], ic: 'flame', match: 'Dance', cta: 'a Dance trial class' },
    },
  },
};

export function score(kind, answers) {
  const q = QUIZZES[kind] || QUIZZES.music;
  const tally = {};
  answers.forEach((k) => { tally[k] = (tally[k] || 0) + 1; });
  const max = Math.max(...Object.values(tally));
  const tied = Object.keys(tally).filter((k) => tally[k] === max);
  const last = answers[answers.length - 1];
  const key = tied.includes(last) ? last : tied[0];
  return { key, result: q.results[key] };
}
