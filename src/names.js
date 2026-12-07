'use strict';

// Bot names. Every bot gets a first + last name worked out from its team and number, so
// "Marcus Chen" is the same bot every session. Nothing here is saved and nothing in the
// simulation reads it: names are for the death log and the tags above bots only.
(function (S) {
  const FIRST = ('Aaliyah Abel Adaeze Adrian Aiko Akira Alberto Aleksander Alma Amara Amir Anders Anika Anton Aria Arjun ' +
    'Astrid Ayesha Beatriz Benedict Bianca Bjorn Bruno Callum Camila Carlos Cassius Chidi Chloe Cora Dalia Damian Dana ' +
    'Dario Declan Delphine Dmitri Dominic Edda Eduardo Elena Eliot Emeka Emil Esme Evander Fatima Felix Finn Freya ' +
    'Gabriel Gaia Gideon Greta Hakim Hana Hector Henrik Hugo Ibrahim Idris Ignacio Imani Ingrid Ines Isaac Ivan Jabari ' +
    'Jamal Jana Jasper Javier Jin Joaquin Jonas Josephine Julian Kai Kalani Karim Katya Keiko Kenji Kofi Lars Laila ' +
    'Leandro Leif Leona Liam Lina Lorenzo Luca Lucia Magnus Malik Mara Marcus Mateo Maya Mei Milo Mira Mohan Nadia ' +
    'Naveen Neha Nico Nia Nikolai Noor Oleg Olivia Omar Oscar Otto Pablo Paloma Petra Priya Quentin Rafael Raina ' +
    'Ravi Remy Rhea Rohan Rosa Ruben Saoirse Sasha Selim Serena Silas Soren Sunita Tamsin Tariq Tessa Thea Tobias ' +
    'Tomas Uma Valentina Vera Viktor Wren Xavier Yara Yusuf Zane Zara Zeynep Zoran').split(' ');

  const LAST = ('Abara Acosta Adler Ainsley Akhtar Alvarez Andersson Arkwright Bakshi Barros Bellamy Bergstrom Bishop Blackwood ' +
    'Boateng Brandt Brennan Cabrera Calloway Castellan Chambers Chen Choi Cordero Cruz Dahl Dalton Delacroix Demir Diaz ' +
    'Donovan Drummond Duarte Eastwood Ekstrom Ellery Espinoza Farrow Fenwick Fischer Flores Fontaine Frost Gallagher ' +
    'Garza Gentry Gordon Grayson Haddad Halloran Hartmann Hassan Hawthorne Hayashi Hollis Holm Huang Hussain Ibarra ' +
    'Iverson Jansen Jarvis Jovanovic Kaplan Kasprzak Keane Kessler Khalil Kim Kowalski Kruger Lagos Lambert Larkin ' +
    'Lindqvist Lopez Lund Madsen Maddox Mahlangu Marlowe Mbeki Medina Mercer Mikhailov Mori Moreau Morrow Nakamura ' +
    'Navarro Neumann Nguyen Novak Nyland Oduya Okafor Okonkwo Olsen Ortega Osei Pavlov Pellegrin Petrov Pike Quill ' +
    'Quinn Rahman Ramos Rao Reyes Rhodes Rivera Rossi Rowan Salazar Sandoval Santos Sato Schmidt Sharma Silva Singh ' +
    'Solberg Sorensen Stark Strand Sullivan Takeda Tanaka Thorne Tran Turner Ueda Underhill Vance Varga Vasquez Vega ' +
    'Vidal Volkov Wagner Walsh Weber Whitlock Winter Wolfe Yamada Yilmaz Zaman Zhang Zielinski').split(' ');

  const NF = FIRST.length, NL = LAST.length, N = NF * NL;
  // Walking the (first, last) grid with a step that shares no factor with N visits every
  // combination once before repeating, and looks shuffled. Teams start half a lap apart.
  let STEP = 7919;
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  while (gcd(STEP, N) !== 1) STEP += 2;

  S.botName = function (team, num) {
    const i = (Math.imul(num | 0, STEP) + (team === 'red' ? Math.floor(N / 2) : 0)) % N;
    return FIRST[i % NF] + ' ' + LAST[Math.floor(i / NF) % NL];
  };
  S.NAME_COUNT = N;
})(Skizzle);
