// Shows the assistant's answers: paragraphs, "-" bullets and **bold** only. No HTML from the model is used.
import React from 'react';
import PropTypes from 'prop-types';

const inline = (text, keyPrefix) => text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (
    /^\*\*[^*]+\*\*$/.test(part) ?
        <strong key={`${keyPrefix}-${i}`}>{part.slice(2, -2)}</strong> :
        <React.Fragment key={`${keyPrefix}-${i}`}>{part}</React.Fragment>
));

const RichText = ({text}) => {
    const blocks = [];
    let list = null;
    text.replace(/\r/g, '').split('\n').forEach((raw, i) => {
        // Headings are not wanted in a chat bubble: show them as bold lines.
        const line = raw.replace(/^#{1,6}\s+/, '').trim();
        const bullet = /^[-*•]\s+(.*)$/.exec(line);
        if (bullet) {
            if (!list) {
                list = [];
                blocks.push({type: 'list', items: list});
            }
            list.push(bullet[1]);
            return;
        }
        list = null;
        if (line) blocks.push({type: 'p', text: line, heading: /^#/.test(raw.trim()), key: i});
    });
    return (
        <React.Fragment>
            {blocks.map((block, i) => (block.type === 'list' ? (
                <ul key={`l${i}`}>
                    {block.items.map((item, j) => <li key={j}>{inline(item, `${i}-${j}`)}</li>)}
                </ul>
            ) : (
                <p key={`p${i}`}>{block.heading ? <strong>{block.text}</strong> : inline(block.text, `p${i}`)}</p>
            )))}
        </React.Fragment>
    );
};

RichText.propTypes = {
    text: PropTypes.string.isRequired
};

export default RichText;
