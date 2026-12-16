// Ad format starters for the Agent. Each one hands Robin a brief to plan and produce.
export const VIDEO_FORMATS = [
  { id: "remake", name: "Remake a winner", attach: "video", blurb: "Attach an ad that already performs and get the same structure rebuilt for your product.", brief: "I'm attaching a video ad that already performs. Break down its hook, beats and pacing, then remake it for my product with a new actor and script. Plan it first, then generate." },
  { id: "drama", name: "Micro-drama", blurb: "A vertical mini-episode with a twist at the end that makes people want part 2.", brief: "Make a 30-45s vertical micro-drama episode that naturally features my product and ends on a cliffhanger. Write the scenes, then build them with Scene Builder." },
  { id: "podcast", name: "Podcast clip", blurb: "Two hosts mid-conversation, and your product is the answer to the question.", brief: "Make a podcast-style clip: two hosts at mics, one asks a relatable problem question and the other answers with my product. Cast both, write the dialogue, and generate the talking shots." },
  { id: "3d", name: "3D animated story", blurb: "A short animated-film moment that sells without feeling like an ad.", brief: "Make a 20s 3D-animated (feature-film style) story ad for my product: a character with a problem, a moment of discovery, a happy ending. Storyboard 4 scenes, then generate them." },
  { id: "ugc", name: "Talking-head UGC", blurb: "A creator talks straight to the phone about why they love it.", brief: "Make a 20s talking-head UGC video: cast a creator that fits my audience, write a hook-first script, and generate the talking video." },
  { id: "sitcom", name: "Retro sitcom", blurb: "A living-room scene with a studio audience, the product is the punchline.", brief: "Make a retro sitcom-style ad scene (warm 90s TV look, studio-audience energy) where my product is the punchline. Storyboard 3-4 shots, then generate." },
  { id: "inside", name: "Inside-the-body explainer", blurb: "Clean 3D medical-style visuals showing how it works.", brief: "Make a 3D medical-animation explainer showing how my product works inside the body (clean, clinical, trustworthy). Storyboard 4 scenes with a voiceover script, then generate." },
  { id: "paper", name: "Paper cut-out explainer", blurb: "A handmade cut-paper look that walks through the benefit.", brief: "Make a paper cut-out / collage-style explainer ad for my product: 4 scenes with a short voiceover. Storyboard, then generate keyframes and animate them." },
  { id: "whiteboard", name: "Whiteboard lesson", blurb: "A hand-drawn lesson where the product solves the problem.", brief: "Make a whiteboard-drawing style ad that teaches the problem and lands on my product as the answer. Write the voiceover and 4 scenes, then generate." },
  { id: "jingle", name: "Jingle ad", blurb: "Your message as a catchy song, cut to the music.", brief: "Write a 20s catchy jingle about my product, generate the music, and cut product visuals to it in the Editor." },
  { id: "stopmotion", name: "Stop-motion static", blurb: "A still ad that assembles itself piece by piece.", brief: "Turn my product into a stop-motion style animation where the ad builds itself piece by piece. Make the keyframes, then animate them." },
];
export const CAROUSEL_FORMATS = [
  { style: "photo", name: "Photo story", blurb: "A full-bleed photo on every slide with the words on top." },
  { style: "twotone", name: "Two-tone poster", blurb: "Big lines on two colours that swap each slide." },
  { style: "chalk", name: "Chalkboard", blurb: "A strong opinion written in bright chalk." },
  { style: "paper", name: "Paper notes", blurb: "Soft paper tones, serif type, a personal feel." },
  { style: "editorial", name: "Editorial", blurb: "Taught like a magazine feature." },
  { style: "grid", name: "Poster board", blurb: "Punchy tips on a worn yellow board." },
];
