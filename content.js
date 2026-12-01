/**
 * Verified, verbatim quotes by John Birt (Lord Birt) and named contemporaries about him.
 * Every entry is attributed to its speaker and primary published/broadcast source.
 */

export const INTERSTITIAL_CARDS = [
  {
    tag: 'JOHN BIRT',
    speaker: 'John Birt',
    source: 'The Independent, 29 August 1993',
    text: "It's not a lot of fun when these attacks are so personal but you have got to keep your eye on the ball and not worry about what's in the papers.",
  },
  {
    tag: 'JOHN BIRT',
    speaker: 'John Birt',
    source: 'The Harder Path (note to David Frost), quoted in The Independent, 16 January 2009',
    text: 'Keep up the pressure at all times: you will win only if you can, so to speak, sprint the mile.',
  },
  {
    tag: 'JOHN BIRT',
    speaker: 'John Birt',
    source: 'Edinburgh Television Festival, August 1996 (quoted in The Guardian, 27 June 1999)',
    text: "Don't diminish the BBC. Let it flower; let it blossom; let it flourish; let it pioneer; let it grow!",
  },
  {
    tag: 'JOHN BIRT',
    speaker: 'John Birt',
    source: 'The Independent, 17 February 1997',
    text: 'Being Director General of the BBC is not only a job at the top of the industry in which I have spent my whole working life but it is one of the most privileged positions to hold in the whole of British society.',
  },
  {
    tag: 'JOHN BIRT',
    speaker: 'John Birt',
    source: 'The Independent, 29 August 1993',
    text: "Dennis Potter's speech was powerfully argued, wonderfully poetic and lyrical. But it told a story of the BBC which was bleakly pessimistic and had no basis in reality. We are in a strong and healthy condition.",
  },
  {
    tag: 'JOHN BIRT',
    speaker: 'John Birt',
    source: 'The Independent, 29 August 1993',
    text: 'Something has gone wrong. The originality is not there as it was in the Sixties.',
  },
  {
    tag: 'JOHN BIRT',
    speaker: 'John Birt',
    source: 'The Independent, 29 August 1993',
    text: 'I would like to wean the BBC away from bureaucracy. There are far fewer bureaucrats in the BBC now than a few years ago.',
  },
  {
    tag: 'JOHN BIRT',
    speaker: 'John Birt',
    source: 'The Guardian, 22 October 2002',
    text: 'The BBC I went into in 1987 was on the rocks. It had severe problems. Its journalism was not strong. It was creatively patchy. It was bloated and inefficient.',
  },
  {
    tag: 'JOHN BIRT',
    speaker: 'John Birt',
    source: 'July 1994 (quoted in The Guardian, 27 June 1999)',
    text: 'We are going to go on the attack around the world - we are going to overtake CNN as the major news provider.',
  },
  {
    tag: 'ON JOHN BIRT',
    speaker: 'Greg Dyke',
    source: 'MacTaggart Lecture, Edinburgh Television Festival, 25 August 2000',
    text: "Remember when John Birt set up BBC Online? He was widely accused of wasting licence payers' money and yet now it is the most visited content site in Europe and widely loved by some of the very people who accused him of wasting money at the time.",
  },
  {
    tag: 'ON JOHN BIRT',
    speaker: 'Greg Dyke',
    source: 'MacTaggart Lecture, Edinburgh Television Festival, 25 August 2000',
    text: 'Look at the venom directed at John Birt - the man who had the courage to start the modernisation process at the BBC.',
  },
  {
    tag: 'ON JOHN BIRT',
    speaker: 'Michael Grade',
    source: 'BBC4, Understanding John Birt (The Guardian, 28 October 2002)',
    text: "He was very hierarchical in his thinking. He wouldn't talk to anybody in the lift who wasn't his direct report.",
  },
  {
    tag: 'ON JOHN BIRT',
    speaker: 'Michael Grade',
    source: 'BBC4, Understanding John Birt (The Guardian, 28 October 2002)',
    text: 'My problem with him is that when he got to the BBC the lust for power rather overpowered his great instincts and I did not recognise this change until too late.',
  },
  {
    tag: 'ON JOHN BIRT',
    speaker: 'John Tusa',
    source: 'BBC4, Understanding John Birt (The Guardian, 28 October 2002)',
    text: 'I think his theory of journalism is almost total rubbish. It bears no relationship to the nature of events. It bears no relation to what gathering news on the ground is like.',
  },
  {
    tag: 'ON JOHN BIRT',
    speaker: 'Michael Checkland',
    source: 'Letter to The Times (quoted in The Guardian, 22 October 2002)',
    text: 'The rest is history - but whose version?',
  },
  {
    tag: 'ON JOHN BIRT',
    speaker: 'Janet Street-Porter',
    source: 'The Observer, 26 October 2002',
    text: "I don't know if a man like that can be happy. He is always looking to the next thing.",
  },
  {
    tag: 'ON JOHN BIRT',
    speaker: 'Cilla Black',
    source: 'The Observer, 26 October 2002',
    text: 'He is a great dancer. He is not the John Birt people think he is.',
  },
  {
    tag: 'ON JOHN BIRT',
    speaker: 'Nigel Williams',
    source: 'The Observer, 26 October 2002',
    text: 'Birt set up a process that was unstoppable and that gradually strangled creativity. There was a big divorce between the programme-makers and management, and power became centralised.',
  },
  {
    tag: 'ON JOHN BIRT',
    speaker: 'Bill Gates',
    source: 'BBC News (cited in Wikipedia: John Birt, Baron Birt)',
    text: "The BBC's move into online media has set high standards for the rest of the world and has ensured that, through the power of the internet, the BBC continues to be respected and recognised as a trusted source of news and information in the digital age.",
  },
];

export function pickInterstitialCard(rng, indexOffset = 0) {
  const idx = Math.floor((rng ? rng() : Math.random()) * INTERSTITIAL_CARDS.length + indexOffset) % INTERSTITIAL_CARDS.length;
  return INTERSTITIAL_CARDS[idx];
}
