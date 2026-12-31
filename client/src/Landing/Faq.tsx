import { FAQS } from "./data";
import SectionHeading from "./SectionHeading";

export default function Faq() {
  return (
    <section id="faq" className="landing-section">
      <SectionHeading label="08 / FAQ" title="Questions." />
      <div className="faq-list">
        {FAQS.map((faq) => (
          <details key={faq.question}>
            <summary className="mono">{faq.question}</summary>
            <p>{faq.answer}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
